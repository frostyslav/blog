---
author: Rostyslav Fridman
pubDatetime: 2026-12-06T10:00:00Z
title: When SNPedia went dark, I wrote snpdex
featured: false
draft: false
tags:
  - genomics
  - go
  - open-source
  - side-projects
description: SNPedia started returning Access Denied and my OSGenome2 pull request went unanswered, so I wrote snpdex, a Go and SQLite tool that matches raw DNA files against downloadable catalogues and can ask a local Ollama model about the results.
---

In [the last post](/posts/making-sense-of-my-dna/) I adapted OSGenome to read my Ancestry file, and I said I would carry on with OSGenome2 and a local AI model. That plan lasted a couple of months. The upstream repository was already quiet, and then the website all of it depended on started refusing requests. This post covers what I built instead, and how two local AI models, asked about the same result of mine, gave me conflicting answers.

## Table of contents

## Two things stopped working

The first was the repository. I had opened [a pull request](https://github.com/mentatpsi/OSGenome2/pull/37) against OSGenome2 on the day I published the last post, to teach it Ancestry's file format. Nobody has commented on it or merged it, and the last commit upstream is from 19 May.

The second was SNPedia. In November it began returning `Access Denied`. I got the same answer from two countries, and [people on Reddit report the same](https://www.reddit.com/r/SNPedia/comments/1xp1p11/snpedia_taken_down/). [SNPedia](https://www.snpedia.com/) is the wiki that both OSGenome and OSGenome2 use for every description in the grid, and it has belonged to [MyHeritage since 2019](https://magazine.myheritage.com/myheritage-news/myheritage-acquires-promethease-and-snpedia/). I don't know whether the block is permanent, and the site doesn't say.

Forking would not have helped with the second problem. A fork of a tool that scrapes one website still scrapes one website.

## What I wanted instead

SNPedia was already the weakest part of the old design, for reasons that go beyond the outage:

- It is a community wiki, so the quality of an entry varies.
- It has to be crawled page by page, which is slow and loads someone else's servers.
- The data comes out as wiki markup that has to be parsed, and I had already spent evenings on orientation and build mismatches there.
- It was one source, so when it failed everything failed.

Several public databases, among them ClinVar and the GWAS Catalog, publish their data as plain files, with documented formats and stated terms. Reading those removes the crawling and the markup parsing, and it changes what the tool can say about a genotype.

So I started a new project, **[snpdex](https://github.com/frostyslav/snpdex)** (short for "SNP index"), rather than patching the old ones.

## What snpdex is

snpdex is a single Go binary with an embedded web interface. It runs on your machine, and your genome is not uploaded anywhere unless you point it at a remote Ollama server (see below). The quick start:

```sh
make build
./bin/snpdex import ~/Downloads/genome_John_Doe.zip
./bin/snpdex update
./bin/snpdex serve
```

Then open `http://127.0.0.1:8080`. Import and update are also available from the web interface.

A few choices differ from OSGenome:

- **Go instead of Python.** It builds to one static binary. The only direct dependency is a pure-Go SQLite driver, so there is no virtual environment and no C toolchain. A Docker image on distroless is available for people who prefer containers.
- **SQLite instead of JSON and JSONL.** Your genotypes and every catalogue live in one file, `snpdex.db`, readable only by its owner because it holds your genome. Importing a catalogue replaces that source in one transaction, so a failed or cancelled update leaves the previous data in place. `snpdex update` can run while the server is up, and the server picks up the new data without a restart.
- **Four chip formats.** It reads 23andMe, AncestryDNA, MyHeritage and FamilyTreeDNA files. The delimiter, column layout and format are detected from the content, and `.zip` and `.gz` downloads work as they are. Ancestry's quirks (two allele columns, chromosomes 23 to 26 for X, Y and MT, `0` for a no-call) are handled in the parser and covered by tests.
- **Catalogues instead of one wiki.** ClinVar, ClinPGx, the GWAS Catalog and a few others are downloaded as plain files and stored next to your genotypes.
- **A local model, as in OSGenome2.** If you run [Ollama](https://ollama.com), snpdex can explain a finding and chat about your results.

## How it fits together

![Architecture diagram: a raw DNA file goes through the genome parser into SQLite. The updater downloads catalogues from NCBI, ClinPGx, EMBL-EBI and ClinGen and writes them to the same database. The analysis step matches genotypes and catalogues on rsID and hands a snapshot to the HTTP server, which serves the web UI and exports and talks to an Ollama server.](_snpdex-assets/architecture.svg)

The database holds two kinds of data: your genotypes and the catalogues. The analysis step joins them on rsID, checks the strand, ranks the results and keeps the findings in memory as a snapshot. The HTTP server reads from that snapshot, so search, filters, sorting, paging and exports work on the ranked list in memory. The snapshot is rebuilt when you import a new file or update a catalogue.

The server is also where the safety defaults sit. It listens on localhost, rejects requests whose `Host` header is not localhost (which blocks DNS rebinding from web pages), rejects cross-site requests that change state, sets a strict Content Security Policy and loads nothing from CDNs. Request logs record paths and never query strings, because a search can name a gene.

## Catalogues

A catalogue is one downloadable data set. Each adds a different kind of finding:

| Catalogue                                                  | What it adds                                                                                                                                                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [ClinVar](https://www.ncbi.nlm.nih.gov/clinvar/)           | Health findings: variants you carry that are classified as pathogenic, likely pathogenic, risk factor, drug response or protective. Each has review stars and a population frequency, and rare variants are flagged.     |
| [ClinPGx](https://www.clinpgx.org/) (formerly PharmGKB)    | Drug response, with the statement for your exact genotype and an evidence level from 1A to 4. Haplotype annotations such as CYP2D6 are skipped, since a chip cannot call them.                                           |
| [GWAS Catalog](https://www.ebi.ac.uk/gwas/)                | Trait associations from genome-wide studies, with p-value, effect size and study. Only associations with p < 5×10⁻⁸ and a single risk allele at a single rsID are kept. Trait categories add a filter on the Traits tab. |
| [MedGen](https://www.ncbi.nlm.nih.gov/medgen/) inheritance | Whether a ClinVar condition is dominant or recessive, so one copy of a recessive variant reads as "most likely a carrier".                                                                                               |
| [ClinGen](https://clinicalgenome.org/) validity            | How well established the gene-disease link is. Off by default.                                                                                                                                                           |

Compared with a one-line summary from a wiki page, the first three answer a question I had in the last post. ClinVar says how many stars of review stand behind a classification. ClinPGx says what applies to my genotype rather than listing all of them. The GWAS Catalog says which study, how strong and how many studies agree, which answers the "says who?" that the Ancestry trait cards left open.

Benign and uncertain ClinVar classifications are left out, and findings are ranked: ClinVar and ClinPGx first, GWAS traits below them, ordered by p-value.

### Why nothing is bundled

snpdex is released under the MIT license. The data it reads has its own terms. ClinVar is free of restrictions, with a request to cite. ClinPGx is [CC BY-SA 4.0, and its terms add that the data cannot be sold](https://blog.clinpgx.org/changes-to-pharmgkb-data-licensing/). The GWAS Catalog falls under EMBL-EBI's terms of use. ClinGen is CC0.

An MIT-licensed binary cannot promise ClinPGx's share-alike and no-sale terms, so the repository contains no third-party data. The **Data** page of the web interface lists every catalogue with its size and license, and you tick the ones you want. The choice is stored in the database and decides what `snpdex update` downloads. Each file goes from the publisher to your machine. ClinVar's download is checked against its published MD5 checksum (which catches corruption, not tampering), and every download has a size cap so that a wrong URL cannot fill the disk. A `NOTICE` file carries the attributions.

## Matching, and where it can be wrong

The same variant reads as A on one DNA strand and T on the other, so a tool has to know which strand each source used. In OSGenome that knowledge came from SNPedia, which records a "stabilized orientation" for each SNP, and OSGenome complemented the alleles of every SNP marked minus. Nothing checked the result, so a wrong or missing flag gave a wrong row with no warning. The flag also lived in SNPedia, which is now unreachable.

snpdex has no such flag to trust, so it relies on sources that agree and checks them against each other:

- **A shared convention.** Ancestry and 23andMe files, ClinVar and [ClinPGx](https://www.clinpgx.org/variantAnnotations) report alleles on the plus strand, so their alleles compare directly. I assume the same for MyHeritage and FamilyTreeDNA files.
- **Matching on rsID.** The genome build does not change which genotype is paired with which record. snpdex uses ClinVar's GRCh37 release and warns when a chip file's header names build 36 or 38, because the positions it shows would be off. rsIDs are matched exactly, so an rsID that dbSNP has since merged into another is missed, not mispaired.
- **A check against ClinVar.** If a base in your call is not one of ClinVar's alleles at that rsID, the call is skipped and counted. When more than 2% of the checked sites fail (and at least 200 were checked), the web interface warns that the file may use another strand or build. The check cannot see a flip at A/T and C/G sites, where both strands use the same two bases.

The GWAS Catalog is the one source where the strand is unknown, because each study reports its risk allele on whichever strand it used. snpdex decides from your own call. If your genotype contains the reported allele, it uses it as reported. If it contains neither the allele nor its complement, there is no finding.

The complement case works like this. Say the reported allele is A and you are C/T. You carry no A, and because you are heterozygous the site's alleles are C and T, so the study must have used the other strand, where A is T. snpdex converts the allele, marks the finding "strand converted" and counts one copy. If you are homozygous for the complement, the call is ambiguous, so the association is left out and counted. The same A/T and C/G limit applies here: a homozygous call at such a site can be wrong. The README has the full rule and how I checked it against about 10,000 lead SNPs.

## Asking questions with Ollama

With a model pulled into Ollama, snpdex has two features. **Explain** sends one finding to the model. **Chat** sends the 25 highest-ranked findings as a system prompt, followed by your messages. In both cases the server builds the prompt from its own data. The browser cannot supply the findings.

The prompt gives the model the facts of each finding: gene, genotype, classification, review stars, copies carried, conditions, frequency. It states that the text between its markers is data and not instructions, which lowers but does not remove the risk from third-party catalogue text, and it appends fixed caveats: chip calls of rare variants are often wrong, one copy of a recessive variant usually means being a carrier, and genetics is one factor among many. The model is asked to suggest a doctor, pharmacist or genetic counselor for health or medication decisions.

Apart from catalogue downloads, the only things that leave the process are those prompts. They go to the Ollama server you configure with `OLLAMA_URL`, so if that points at another machine, your findings go there. The interface says what is sent. Treat its output as a reading aid and check it against the catalogue entry.

### Two models, one finding

I asked two models to explain the same drug-response finding, a variant in _VKORC1_, a gene that affects how much warfarin a person needs. ClinVar lists it as "drug response" for "warfarin response - Dosage", reviewed by an expert panel (three of four stars). The prompt contains the classification, the condition name, the review status and the allele I carry. It does not say which way that allele moves the dose.

ClinPGx does say. Its annotation says that people with my genotype may need a higher warfarin dose than carriers of the other allele (evidence level 1B). snpdex shows that statement as a separate finding when the ClinPGx catalogue is loaded, but the Explain prompt for the ClinVar finding does not include it.

`gemma3:12b` got the direction backwards. It said my genotype means more sensitivity to warfarin and a lower dose, and it attributed that to "the data". It also said the evidence was stronger because the allele is common, since "common variants often have a more noticeable impact". That reasoning is wrong too. Allele frequency says how many people carry a variant, not how much it changes anything, and common variants tend to have small effects.

`qwen3.6:35b-a3b`, which is much slower on my hardware, was closer to ClinPGx. It said my genotype means a standard dose, with lower doses for people with the other versions, and that no action is needed if I'm not taking warfarin. It also called my allele the "reference" version, although ClinVar lists it as the alternate allele, and spent a paragraph on carrier status for recessive conditions. That paragraph came from a caveat in the prompt and has nothing to do with a drug response.

Neither said where the direction came from, or that it was a guess, and both were calm and well organized. Without the ClinPGx statement I could not have told which one to believe. A local model can read the data and still supply a direction that the data does not contain. This is why neither snpdex nor the model's output is medical advice. Use the explanation to understand the catalogue entry, and take any decision about a medication to a doctor or pharmacist.

## What this is not

snpdex is a hobby project working on a small slice of a genome. An AncestryDNA file has roughly 600,000 to 700,000 positions. A whole genome has about 3 billion. Chips test preselected positions and miscall rare variants. In a UK Biobank study, most very rare pathogenic variants that chips called were not confirmed by sequencing ([Weedon et al., BMJ 2021](https://doi.org/10.1136/bmj.n214)). Anything that looks health-relevant needs a clinical test and a doctor.

If you have sequenced your whole genome, use [OwnGenome](https://github.com/GeiserX/OwnGenome) instead. I took snpdex's import checks from its chip data guide, and `snpdex convert` writes a sorted TSV that the guide's `bcftools` steps can turn into a VCF.

## Works offline

OSGenome gave me the idea and OSGenome2 showed me what a local model could add, and snpdex credits both. Every catalogue it uses is a file I download once and keep in the database. If a publisher moves or disappears, updating that catalogue fails, but analysis of the data I already have keeps working.

The code is on [GitHub under the MIT license](https://github.com/frostyslav/snpdex). If your chip isn't supported or you want a catalogue added, open an issue and I'll answer it.
