---
author: Rostyslav Fridman
pubDatetime: 2026-08-25T09:00:00Z
title: Making sense of my own DNA with OSGenome
featured: false
draft: false
ogImage: _osgenome-assets/ancestry-regions-matches.png
tags:
  - genomics
  - python
  - open-source
  - side-projects
description: How an underwhelming Ancestry test led me to raw DNA files, SNPedia, and an open-source project I rebuilt to work with my own data.
---

I got my Ancestry DNA results back and spent about ten minutes clicking around before running out of things to look at. A pie chart of regions, a list of distant relatives, and a handful of trait gauges. The actual data sat somewhere behind that donut of percentages, and nobody had offered to show it to me.

> [!NOTE]
> **Update:** SNPedia has since stopped answering requests and OSGenome2 went quiet, so I replaced this setup with a new tool. See [When SNPedia went dark, I wrote snpdex](/posts/snpdex-a-new-home-for-my-dna-data/).

## Table of contents

## The test that left me wanting more

I spit in the tube, mailed it off, and waited a few weeks. When the results email arrived, I clicked through expecting to learn something about myself.

![Ancestry summary cards: a donut chart labelled 7 regions, an Ancestral Journeys map with 1 journey, and a DNA matches panel showing 89 new and 148,413 total matches](_osgenome-assets/ancestry-regions-matches.png)

It's a nice product, but the report doesn't explain itself, doesn't expose the underlying data, and leaves no room for my own questions.

Behind the pie chart, Ancestry had genotyped **over 700,000 SNPs** from my sample. A SNP (single-nucleotide polymorphism, pronounced "snip") is a single spot in your genome where one base is swapped for another, and it's the most common form of genetic variation we have. Research has tried to associate these little switches with all sorts of things: how you metabolize caffeine, whether cilantro tastes like soap to you, how likely you are to go bald.

![Ancestry trait cards for gray hair, birth weight, birthmarks, and cleft chin, each shown as a gauge with a one-line verdict like "unlikely to go gray early"](_osgenome-assets/ancestry-traits.png)

The platform clearly _has_ the trait data. It'll happily tell me I'm unlikely to go gray early or likely to have a cleft chin, rendered as a tidy gauge. But it stops there. It doesn't say which SNP drives a result, how strong the association is, or which study it comes from. Those were the questions I cared about.

I had 700,000 SNPs sitting behind a decorative graphic and couldn't look at a single one. That bothered me enough to go looking for a way in.

## Getting my hands on the raw data

Most of these testing services let you **download your raw DNA data**. I didn't know that at first. The option is usually buried a few menus deep, behind a settings page nobody visits, but it's there.

A few clicks after I found the button, I had my own file on my laptop: a plain text export with hundreds of thousands of rows, each one an SNP id, a chromosome position, and my specific genotype. No pie chart, no curation. I opened it in a text editor just to scroll through it.

So I had the raw material. What I needed was a way to give it meaning, without handing it off to yet another service with a privacy policy I'd have to squint at. You can't rotate a genome like a leaked password. I wasn't willing to upload it to some random website and hope for the best. If I was going to explore my genome, it would happen on my own machine.

## Finding a project that already got it right

Before writing anything myself, I went looking, and found an open-source project built around exactly this idea. It cross-referenced raw genetic data against [SNPedia](https://www.snpedia.com/), a community-maintained wiki of what individual SNPs are associated with, and presented the results in a filterable grid you could explore at your own pace. Everything ran locally and your DNA never left your machine, which was what I wanted.

It didn't work with my data, though. It was built for a different provider's export format, and formats are where genomics gets fiddly. Different services use different delimiters (Ancestry uses tabs, others use commas) and different column layouts. More subtly, they use different genome _builds_ and orientations. That last one is the sneaky part: SNPedia reports SNPs against the build it was originally created from, while modern testing vendors use a newer reference. When the orientations don't line up, you can end up reading a genotype backwards without realizing it.

## Making it work with Ancestry data

So I adapted it, and that's how I ended up with **[OSGenome](https://github.com/frostyslav/OSGenome)**.

The goal: take an Ancestry raw DNA export, cross-reference it against SNPedia, and show me what my genotypes actually mean, all locally. In practice that meant handling Ancestry's tab-separated format, sorting out the orientation and build mismatches so the genotypes line up correctly, and rate-limiting the crawler so it stays a respectful citizen of SNPedia's servers instead of hammering their API.

It took a few evenings of staring at genotypes that looked backwards before I realized the orientation quirk was doing what the documentation warned it would. The first time the grid loaded with my own data in it, genotypes highlighted and each row linked to a study, made it worth the effort.

The result is a small Flask web app. You point the crawler at your raw data file:

```bash
python3 SNPedia/data_crawler.py -f /path/to/your/ancestry_raw_data.txt
```

It fetches SNP information from SNPedia a few hundred at a time, so you get something to look at quickly rather than waiting for the whole encyclopedia (of ~700k SNPs in an Ancestry file, SNPedia meaningfully covers around 20,000). It keeps track of progress between runs, then serves up a responsive grid where you can filter, sort, export to Excel, and jump straight to any SNP's SNPedia page.

Here's what that looks like once your data is in:

![The OSGenome grid in dark mode, showing a toolbar with Export to Excel, Export to PDF, Lookup on SNPedia, and filter controls, above sortable Name, Short Description, and Genotype variations columns. Two rows are visible: rs2651899 for migraine risk and rs2003046 for male pattern baldness, each listing every possible genotype with my own bolded](_osgenome-assets/dna-explorer.png)

Look at the baldness row (`rs2003046`). The grid lays out every genotype at that position and what each one is associated with, then bolds the one that's mine: `(A;A)`, tied to a 0.57x lower risk. One row up, `rs2651899` shows my `(G;G)` and its 1.2x higher risk for migraines. Mildly reassuring on the hairline, mildly annoying on the headaches.

This is what I wanted from the start: a specific genotype at a specific position, every variation laid out for context, the direction and rough magnitude of the association, and a "Lookup on SNPedia" button to read the underlying research myself. I can explore it at whatever depth I like.

## A word of caution

It would be easy to read a grid like this and start drawing dramatic conclusions. Please don't. A [study of direct-to-consumer raw data](https://www.nature.com/articles/gim201838) found that around 40% of variants reported as clinically significant were false positives. Use this tool for curiosity, not diagnosis. Anything that looks health-relevant belongs in a conversation with a doctor and a proper clinical lab, not a hobby project on your laptop.

There's also a real temptation to see meaning in noise, and SNPedia is upfront about this. Plenty of SNP associations are weak, contested, or drawn from small studies. Treat OSGenome as a starting point for reading.

## An update: OSGenome2 and local AI

Since I started down this path, the original maintainer has released a new version in a separate repo, [OSGenome2](https://github.com/mentatpsi/OSGenome2), and it does something I'd been hoping for.

Even with SNPedia a click away, a grid of SNPs leaves you reading study abstracts and weighing "slightly faster caffeine metabolism" against a wall of caveats. It's rewarding, but it's work. An interpreter sitting next to you, one you could ask "what does this row actually mean for me?", would help.

That's what OSGenome2 adds: you can point **local AI models** at your data, via [Ollama](https://ollama.com/), and have them explain it in plain language.

If you haven't used it, Ollama runs open large language models entirely on your own hardware, models like Llama, Mistral, and Gemma. You pull a model once (`ollama pull llama3.1`, say), and from then on it runs locally, exposing an HTTP API on `localhost` that an application can call much like it would call a cloud provider. The difference is that nothing leaves your machine, and there's no API key or per-token bill.

That matters for genetic data. OSGenome already kept your genotypes local; it only ever fetched public SNP descriptions. The obvious way to add AI explanations would have broken that: pasting your variants into a cloud chatbot is exactly the "upload the most personal file you own to a stranger's server" move I'd spent the whole project avoiding. Running the model through Ollama keeps the explanations and the data on the same laptop.

The catch, again, is that OSGenome2 is built for 23andMe data rather than Ancestry. I've started adapting it the same way I did the first time. I'm hoping the PRs get accepted upstream so everyone benefits. If they don't, I'll carry on the work in my own fork, and this time I'll have a local model to help read the results.

## Why I do projects like this

My day job is cloud architecture and platforms at scale: SLAs, stakeholders, more moving parts than any one person can hold in their head. A project this small and this personal is a good counterweight. Just me, a genome file, and whatever I feel like asking it. No on-call rotation attached.

If you've taken one of these tests and felt that same pang of _is that it?_, go find the download button and poke at your raw data. The code is open source and runs entirely on your machine. You can find [OSGenome on GitHub](https://github.com/frostyslav/OSGenome), and I'd love to hear what you turn up, or what format you'd like it to read next.
