// The model behind meaning search: BAAI/bge-small-en-v1.5 (MIT license), made
// smaller for CPUs. It turns text into 384 numbers and can't write anything.
// It understands English, and reads about the first 380 words of a text.
//
// The model file (34 MB) is downloaded from Hugging Face the first time the
// server starts and kept in node_modules. After that it loads without the
// internet. No page text is ever sent anywhere.

import path from "path";
import { env, pipeline } from "@huggingface/transformers";

const MODEL = "Xenova/bge-small-en-v1.5";
// Pinned, so everyone runs the same file and a new upload can't change it.
const REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3";
// The library's own `revision` option still asks for the newest version online
// at every start, so the version is part of the address and the folder instead.
env.remotePathTemplate = `{model}/resolve/${REVISION}/`;
env.cacheDir = path.join(env.cacheDir, REVISION);
env.allowLocalModels = false;

const RETRY_AFTER_MS = 5 * 60 * 1000;

// Well over what the model reads. The whole text is split into words before it
// is cut to size, so a huge one would hold up the server and fill its memory.
const MAX_CHARS = 4000;

// The model's authors ask for this in front of questions, not of page text.
const QUESTION_PREFIX = "Represent this sentence for searching relevant passages: ";

export function createEmbedder() {
  let loading = null;
  let failedAt = 0;

  // Loads once. After a failure (no internet, say) it fails fast for a while,
  // then tries again, so a server can recover without a restart.
  function load() {
    if (loading && !(failedAt && Date.now() - failedAt > RETRY_AFTER_MS)) return loading;
    failedAt = 0;
    loading = pipeline("feature-extraction", MODEL, { dtype: "q8" });
    loading.catch(() => (failedAt = Date.now()));
    return loading;
  }

  async function embed(text) {
    const extract = await load();
    const output = await extract(text.slice(0, MAX_CHARS), { pooling: "cls", normalize: true });
    return Float32Array.from(output.data);
  }

  return {
    // Saved with every vector: vectors from different models can't be compared.
    model: `${MODEL}@${REVISION.slice(0, 8)}/q8`,
    // Below this, a "closest" text isn't about the question at all. Chosen
    // with tests/meaning.test.mjs; check it again if the model changes.
    minSimilarity: 0.53,
    load,
    // The model finds every text in a script it doesn't know alike, so asking
    // it would return unrelated text. Languages in Latin letters do get through.
    understands(text) {
      const letters = text.match(/\p{L}/gu) ?? [];
      return letters.filter((c) => /\p{Script=Latin}/u.test(c)).length * 2 >= letters.length;
    },
    embedText: embed,
    embedQuery: (question) => embed(QUESTION_PREFIX + question),
  };
}
