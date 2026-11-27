---
author: Rostyslav Fridman
pubDatetime: 2026-11-27T10:00:00Z
title: The pipeline behind my paperwork
featured: false
draft: false
tags:
  - self-hosting
  - truenas
  - paperless-ngx
  - ocis
  - privacy
  - ollama
  - backups
  - zfs
description: How my documents get backed up, imported and tagged by a local LLM at home, and why Paperless-ngx kept importing the same files.
---

For months the same PDFs kept landing in my Paperless-ngx inbox. The files hadn't changed and my sync tool only copied changes, so it made no sense. The cause was how Paperless treats its consume folder. This post covers the fix, the pipeline around it and how I back it all up. The pieces are [OCIS (ownCloud Infinite Scale)](https://github.com/owncloud/ocis), [Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx) and my own dump tool, which I only touched on in [my post about the 22cm cube](/posts/my-22cm-cube-that-replaced-the-cloud/).

I keep a lot of sensitive paperwork: contracts, tax documents, medical letters, official papers in Ukrainian and German. No document is sent anywhere to be processed, and the AI part runs on a separate PC in my home. The one exception is the offsite backup, where pCloud stores my files unencrypted. I accept that trade-off, and the [Backups](#backups) section explains why.

## Table of contents

## The pipeline

Everything except the LLM runs on a [TrueNAS SCALE](https://www.truenas.com/) NAS.

1. I put a file into OCIS from the web UI, the desktop client or the phone. It replaces Google Drive, and I edit office documents in it with [Collabora Online](https://www.collaboraonline.com/).
2. [ocis-dump](https://github.com/frostyslav/ocis-dump/), a tool I wrote in Go, runs every night and writes the contents of OCIS to a plain folder tree on a ZFS dataset.
3. A TrueNAS Cloud Sync task pushes that folder to [pCloud](https://www.pcloud.com/), a Swiss cloud storage provider (I use its EU data region), as the offsite backup.
4. In the same run, ocis-dump places every new or changed file into the consume folder of Paperless-ngx.
5. Paperless-ngx does OCR, then asks a local [Ollama](https://ollama.com/) instance for a title, a correspondent and tags.
6. Two more Cloud Sync tasks push the Paperless database and media folders to pCloud, so the titles, tags and correspondents survive a lost NAS (see [Backups](#backups)).

![Pipeline diagram: files added to OCIS are dumped nightly by ocis-dump into a backup folder, which Cloud Sync copies to pCloud, and into a consume folder that Paperless-ngx imports, with a local Ollama on a separate PC adding title, correspondent and tags. A second Cloud Sync path sends the Paperless database and media to pCloud.](_ocis-paperless-assets/architecture.svg)

ocis-dump writes two folders under a single `/drive` mount. `/drive/backup` holds the full readable tree. `/drive/consume` holds only the new or changed files, as hardlinks to the same data. Only the backups leave the home network: the readable tree and the Paperless database and media (see [Backups](#backups)).

OCIS stores files in its own internal format. Blobs are kept under node IDs, and the real names and folder structure live in metadata files. You can't point rclone at the data directory and get something readable, and you can't point Paperless at it either. ocis-dump rebuilds the readable tree.

## ocis-dump

The idea comes from [dylarm/ocis-storage-dumper](https://github.com/dylarm/ocis-storage-dumper), a Python tool that walks the OCIS storage and rebuilds the real folder tree. I kept my own modified fork of it ([frostyslav/ocis-storage-dumper](https://github.com/frostyslav/ocis-storage-dumper)), then rewrote the whole thing in Go as [ocis-dump](https://github.com/frostyslav/ocis-dump/). It is one static binary, also published as a multi-arch Docker image.

ocis-dump reads the OCIS storage read-only and writes the files to an ordinary directory tree, using the names and paths you see in the OCIS UI. It also:

- works for personal and project spaces, and can filter by user.
- copies incrementally by comparing size and modification time, so a second run only touches what changed.
- copies in parallel (`--jobs`), with progress output every couple of seconds.
- can delete files from the output that no longer exist in OCIS (`--prune`, off by default; see [Backups](#backups)).
- includes two sub-commands carried over from the Python tool: `mpk` decodes the metadata files, and `symlinks` checks and repairs the node symlink tree.

## The duplicates problem

Paperless-ngx removes a file from the consume folder after it imports it, so the folder works as an inbox. My first setup had no separate consume folder. ocis-dump wrote the readable tree into the same folder that Paperless consumed from. Paperless imported each file and deleted it, so on the next nightly run ocis-dump found the file missing from its output and copied it back, and Paperless imported it again. I still don't know why Paperless's duplicate detection didn't reject the repeats.

By the time I noticed, Paperless held about 87,000 documents instead of the 845 real ones. I removed the duplicates with a script, and the deleted files left about 220 GB in the Paperless trash folder.

The fix went into the tool. `--changes-dir` takes a directory and, in addition to the usual output, places only the files that were new or changed in this run there, at the same relative path. Unchanged files are not placed.

- If the changes directory is on the same filesystem as the output, the files are hardlinked (see the mount note below). Paperless deleting its copy from the consume folder only removes a link, and the backup copy stays intact.
- Each file is written under a hidden temporary name and renamed into place, so Paperless never sees a half-written file.
- ocis-dump never deletes anything from the changes directory. Whatever reads it decides when it is done with a file.

Because the relative path is kept, the folder structure from OCIS arrives in Paperless as well. I turned on `PAPERLESS_CONSUMER_RECURSIVE` and `PAPERLESS_CONSUMER_SUBDIRS_AS_TAGS`, so a file in `Taxes/2025/` gets the tags `Taxes` and `2025` before any AI looks at it.

One case still produces a second copy, on purpose. When I edit a document in Collabora, the changed file goes to Paperless and arrives as a new document next to the old one. I want that, because the new version is a different document and the old one stays as history. Renaming or moving a folder in OCIS has the same effect, since the paths no longer match what ocis-dump saw before.

## Running ocis-dump

ocis-dump runs from a compose stack that mounts the OCIS data read-only, so a bug in ocis-dump can't damage the source. It mounts `/mnt/library/drive` once as `/drive`. `/drive/backup` is the full copy that the pCloud sync reads from, and `/drive/consume` is the Paperless consume folder:

```yaml
services:
  ocis-dump:
    image: frostyslav/ocis-dump:latest
    command:
      - dump
      - --file-progress-min-size=100M
      - --changes-dir=/drive/consume
      - -u=Rostyslav Fridman
      - /ocis
      - /drive/backup
    user: 1000:1000
    volumes:
      - /mnt/library/docker/ocis/data:/ocis:ro
      - /mnt/library/drive:/drive
    restart: on-failure
```

I mount the parent folder once because hardlinks work only within one filesystem. If `backup` and `consume` were two separate bind mounts, the link would fail with `EXDEV` even when both folders are on the same dataset, because Linux treats each mount point as its own filesystem. The tool would fall back to full copies. That works, but it doubles the space used by new files until Paperless has consumed them. The same happens if you split the folders over two datasets.

The container exits when the run is done, so a TrueNAS cron job restarts the stack through the Portainer API at midnight, when I'm unlikely to be uploading anything:

```sh
curl -X POST -H "X-API-Key: <portainer-api-key>" "https://portainer.example.com/api/stacks/<stack-id>/stop?endpointId=<endpoint-id>"
curl -X POST -H "X-API-Key: <portainer-api-key>" "https://portainer.example.com/api/stacks/<stack-id>/start?endpointId=<endpoint-id>"
```

## A Collabora gotcha

OCIS runs with a separate `collaboration` container that speaks WOPI to Collabora, Authentik as the OIDC provider, and [Nginx Proxy Manager](https://nginxproxymanager.com/) terminating TLS (so `PROXY_TLS: "false"`). The entrypoint is `ocis init || true; ocis server`, so the config with random secrets is generated on first start and reused afterwards.

The part that cost me time is Collabora's proof key. OCIS uses the WOPI proof key to verify that requests really come from Collabora, and Collabora generates a new key pair on every container start. After a restart, OCIS no longer trusts the new key and requests fail verification. If you run Collabora in a container, mount a fixed `/etc/coolwsd/proof_key`. I generated the key once, stored it on its own dataset and mounted it as a file:

```yaml
volumes:
  - /mnt/library/docker/collabora/keys/proof_key:/etc/coolwsd/proof_key
```

## Paperless-ngx on TrueNAS

I run Paperless-ngx 3.x from the TrueNAS app catalog: the app container, Postgres, Valkey (the Redis replacement), Tika and Gotenberg. Tika and Gotenberg let it import Office documents, not just PDFs and images. All containers run as non-root with `cap_drop: ALL` and `no-new-privileges`.

### Running as user 1000

The Paperless image normally starts as root and drops privileges, and as part of that it runs `chown` over its data and media directories. On my ZFS dataset this took 20 to 30 minutes, on every start. Running the container directly as `1000:1000` and setting `USER_IS_NON_ROOT=true` skips it. The directories have to be owned by that user in advance, which the TrueNAS app does for you if you pick the same user in the storage settings.

```yaml
paperless:
  user: "1000:1000"
  cap_drop: [ALL]
  security_opt: ["no-new-privileges=true"]
  environment:
    USER_IS_NON_ROOT: "true"
    PAPERLESS_CONSUMER_RECURSIVE: "true"
    PAPERLESS_CONSUMER_SUBDIRS_AS_TAGS: "true"
    PAPERLESS_OCR_LANGUAGE: extra/ukr+deu
    PAPERLESS_TIKA_ENABLED: "1"
    PAPERLESS_TIKA_ENDPOINT: http://tika:9998
    PAPERLESS_TIKA_GOTENBERG_ENDPOINT: http://gotenberg:3000
  volumes:
    - /mnt/library/docker/paperless-ngx/data:/paperless/data
    - /mnt/library/docker/paperless-ngx/media:/paperless/media
    - /mnt/library/docker/paperless-ngx/trash:/paperless/trash
    - /mnt/library/docker/paperless-ngx/tessdata:/usr/share/tesseract-ocr/5/tessdata/extra
    - /mnt/library/drive/consume:/usr/src/paperless/consume
```

This is trimmed from the config the TrueNAS app renders. The container paths for data, media and trash (`/paperless/...`) differ from the `/usr/src/paperless/...` layout of the plain Docker image, so don't copy them into a standalone compose file.

### Ukrainian OCR without root

I need Ukrainian and German. Paperless has `PAPERLESS_OCR_LANGUAGES` for installing extra Tesseract language packs when the container starts, but that runs `apt` and needs root. With a non-root user it can't install anything.

The workaround is that Tesseract only needs the `.traineddata` file. I downloaded [`ukr.traineddata`](https://github.com/tesseract-ocr/tessdata/raw/main/ukr.traineddata) from the main `tessdata` repository (not `tessdata_fast` or `tessdata_best`), put it in its own folder on the host, and mounted that folder into a subdirectory called `extra` inside the Tesseract data directory (see the `tessdata` line above). Then the language setting points at that subdirectory:

```
PAPERLESS_OCR_LANGUAGE=extra/ukr+deu
```

German is already part of the image, so only Ukrainian needs the extra file. Paperless passes the string to Tesseract as is, and Tesseract resolves `extra/ukr` relative to its data directory. It's not a documented setup, so I check it after major upgrades. It still works on Paperless-ngx 3.

## The AI part, and why it's local

I used to run [paperless-ai](https://github.com/clusterzx/paperless-ai), a separate community project that adds LLM features to Paperless-ngx. Paperless-ngx 3 has this built in, so I dropped it and have one container fewer to maintain.

The LLM does not run on the NAS. The NAS has an Intel N100 with no GPU and 32 GB of RAM shared with 70 other containers, so it isn't the place for a 12B model. Instead I use a separate desktop PC in the house with an AMD Radeon RX 7900 XTX (24 GB VRAM), running Ollama (see [my post on running local models](/posts/running-local-models-with-ollama/)) with two models:

- `gemma3:12b` suggests titles, correspondents and tags from the OCR text.
- `bge-m3` produces embeddings. It is multilingual and handles Ukrainian and German.

A Paperless workflow decides when the AI runs. It triggers on new and updated documents, and only when the document does not have the `_ai` tag. At the end of the run the workflow adds that tag, which keeps the model from processing the same document over and over.

If the PC is asleep, the AI task fails and the document stays without the `_ai` tag. I don't mind that. I wake the PC when I want documents processed.

Paperless on the NAS talks to Ollama over the local network. Document text goes from one machine in my house to another and nowhere else. I could use a hosted API, but I won't send my tax returns and medical letters to someone else's server to be processed. The pCloud backup is a different case: it stores files and runs nothing on them.

Processing takes about 20 seconds per document, and I mostly keep the titles it suggests, Ukrainian ones included. A 24 GB GPU is enough for this. I haven't tested anything smaller. Setting up Paperless-ngx with the local model took me an evening, and most of that went into Ukrainian OCR.

Tags and correspondents are the weak spots. I use the names of family members as tags. The model added these tags to documents they had nothing to do with. It also can't tell transliteration variants apart. A Ukrainian name like Yulia can appear as Iuliia or Yuliia, sometimes with a patronymic, and I ended up with several correspondents for one person. The folder-based tags from OCIS are more reliable than the suggested ones. I still skim new documents in the inbox, because the output is a first pass.

## Backups

The pCloud sync is a plain TrueNAS Cloud Sync task on `/mnt/library/drive/backup`. Since ocis-dump writes an ordinary file tree, pCloud contains plain, unencrypted files with their real names. If something happens to me, my family has to be able to open pCloud in a browser and download the documents, and they are not technical. Client-side encryption would add a key and an extra step for them. I chose family access over hiding the files from pCloud.

By default ocis-dump only adds and updates files in the backup tree. It never removes a file when it disappears from OCIS. The Cloud Sync task runs in copy mode too, so a file I delete in OCIS stays in both the local backup tree and pCloud. I have enough space that I don't mind keeping deleted documents.

If that changes, two settings turn the backup into a mirror. The `--prune` flag makes ocis-dump delete files from the backup tree that no longer exist in OCIS, and switching the Cloud Sync task from copy to sync mode carries those deletions to pCloud. `--prune` skips itself if a run had errors or warnings, so a half-read storage can't delete live files.

The titles, tags and correspondents that Paperless adds live in its Postgres database, so they need their own backup. The `database` and `media` folders are separate ZFS datasets, and I protect them in two ways:

- A daily periodic snapshot task keeps seven days of restore points on the NAS. It excludes `trash`, so deleted files don't stay on disk for a week.
- Two Cloud Sync tasks push `database` and `media` to their own pCloud folders in sync mode. Both have "Use Snapshot" ticked, so Postgres is copied from a consistent snapshot instead of while it writes.

The database task runs first, so the later `media` snapshot contains every file the database refers to.

I copy the Postgres files instead of dumping them with `pg_dump`. The cost is that a restore from pCloud needs the right ownership set by hand and the same Postgres major version. I haven't had to restore yet, so those steps are untested.

On the NAS itself, each original exists in three places: OCIS, the backup tree and the Paperless media folder. Offsite it exists twice, in the backup tree and in the Paperless `media` copy.

## The lesson

Check what your import tool does to the source files before you build anything around it. Paperless consumes and deletes. I could have learned that in five minutes from the docs.
