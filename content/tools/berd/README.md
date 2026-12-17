# Instagram Influencer Dataset acquisition

These scripts fetch a seeded sample of posts and photos from the Instagram
Influencer Dataset (Kim, Jiang, Nakada, Han and Wang, "Multimodal Post
Attentive Profiling for Influencer Marketing", WWW 2020). The sample feeds the
filler posts of the study feed.

The dataset is two split zip archives on Google Drive, 37 GB of post metadata
(`posts_info.z01` to `.z18` plus `posts_info.zip`) and 189 GB of photos
(`posts_image.z01` to `.z63` plus `posts_image.zip`). We never download them
whole. Each archive ends in a central directory that gives every member's part
and byte offset. We keep that directory as a TSV index and fetch each post or
photo with one HTTP range request.

Standard library Python only. Run every script as `python3 -I <script>`.
Network calls go through `curl`.

## The data folder

Everything the scripts read and write sits in the data folder, outside the
repo. The scripts take `--berd-dir`. Without it they use `$BERD_DIR`, and
without that `../misinfo-shorts-data/berd` beside the repo root.

| Path | What |
|---|---|
| `parts.json` | Drive file ids of the archive parts, in disk order |
| `influencers.txt` | The dataset's account list (user, category, followers, followees, posts) |
| `index/central-directory.bin`, `index/index.tsv` | Post metadata archive index |
| `index/image-central-directory.bin`, `index/image-index.tsv` | Photo archive index |
| `sample/<category>/<user>-<postid>.info` | Sampled post metadata (JSON) |
| `sample/manifest.tsv` | category, user, followers, file name |
| `sample-images/<category>/<user>-<postid>.jpg` | Photo of each sampled single-photo post |

Drive file ids, usernames and raw files never enter git.

## Procedure

### 1. Get access and record the part ids

Request access to the dataset from its authors. Their reply links two Google
Drive folders. Write the file id of every part into `parts.json`, in disk
order, with the `.zip` part last:

```json
{
  "metadata": {"partSize": 2147483648, "ids": ["<id of posts_info.z01>", "...", "<id of posts_info.zip>"]},
  "images": {"partSize": 3221225472, "ids": ["<id of posts_image.z01>", "...", "<id of posts_image.zip>"]}
}
```

`partSize` is the size in bytes of every part except the last.

`influencers.txt` is small and is downloaded whole from the same folder.

### 2. Build each archive's index

A Drive part downloads from
`https://drive.usercontent.google.com/download?id=<id>&export=download&confirm=t`,
and `curl -r` fetches a byte range of it. For the metadata archive:

```sh
URL='https://drive.usercontent.google.com/download?id=<id of posts_info.zip>&export=download&confirm=t'
curl -sS -L -A Mozilla/5.0 -r -65536 "$URL" -o tail.bin
python3 -I content/tools/berd/parse_index.py --locate tail.bin
# prints {"disk": D, "offset": O, "size": S, "entries": N}
URL='https://drive.usercontent.google.com/download?id=<id of part D>&export=download&confirm=t'
curl -sS -L -A Mozilla/5.0 -r O-$((O + S - 1)) "$URL" -o "$BERD_DIR/index/central-directory.bin"
python3 -I content/tools/berd/parse_index.py "$BERD_DIR/index/central-directory.bin" "$BERD_DIR/index/index.tsv"
```

If the directory runs past the end of part D, fetch the rest from the start of
part D+1 and append it. Do the same for the photo archive, writing
`index/image-central-directory.bin` and `index/image-index.tsv`. The two
indexes hold 9.7 million and 12.9 million rows.

The tests for the parser run without network:

```sh
python3 -I content/tools/berd/test_parse_index.py
```

### 3. Draw the sample and fetch the post metadata

```sh
python3 -I content/tools/berd/sample_posts.py --category fashion=450 --category other=250
```

The draw picks one post per account with a reservoir pass over the index,
then shuffles the accounts of each category and keeps the first N. The seed
is 20261203. The default N is 150 (`--per-category`), and `--category name=N`
sets one category. The random calls happen in a fixed order, so a larger N
keeps the accounts of a smaller draw at the head of each category. Two spellings
in `influencers.txt` are folded into fashion (`fasion` and `fashion 0.5`).

Files already present are skipped, so a rerun resumes. The manifest is
rewritten on every run. A member that may cross a part boundary is skipped and
counted as `split`.

### 4. Fetch the photos

```sh
python3 -I content/tools/berd/fetch_images.py
```

This reads the manifest and fetches `<user>-<postid>.jpg` for each sampled
post. Posts with several photos store them under other names, so they get no
photo here. The run prints counts of `ok`, `have` (already present), `split`,
`fail` and `notjpeg`. Rerun it to retry failures.
