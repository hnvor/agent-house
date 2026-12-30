// Speech recognition on this PC’s GPU (Whisper large-v3 through Vulkan): input is a length (4 bytes) and int16 16 kHz audio, output is a JSON line
import { initWhisper } from '@fugood/whisper.node';
import fs from 'node:fs';
import path from 'node:path';
const DIR = path.join(import.meta.dirname, 'voice'),
  say = o => process.stdout.write(JSON.stringify(o) + '\n');
const JUNK =
  /^(продолжение следует|субтитры|спасибо за (просмотр|внимание)|редактор субтитров|дякую за перегляд|thanks? (you )?for watching|thank you\.?$|[^\p{L}\p{N}]*$|\[.*\]|\(.*\)|\*.*\*)/iu; // the model makes these up on silence
const ctx = await initWhisper({ filePath: path.join(DIR, 'ggml-large-v3-q5_0.bin'), useGpu: true }, 'vulkan');
say({ ready: true });
async function hear(pcm) {
  const run = async language => {
    const r = await ctx.transcribeData(pcm, { language, temperature: 0, beamSize: 5 }).promise;
    return { text: r.result.trim(), lang: r.language };
  };
  const r = await run('auto');
  if (JUNK.test(r.text)) r.text = '';
  return r;
}
let buf = Buffer.alloc(0);
for await (const d of process.stdin) {
  buf = Buffer.concat([buf, d]);
  for (let n; buf.length >= 4 && buf.length >= 4 + (n = buf.readUInt32LE(0));) {
    const pcm = Buffer.from(buf.subarray(4, 4 + n));
    buf = buf.subarray(4 + n);
    try {
      say(await hear(pcm));
    } catch (e) {
      say({ error: 'Recognition: ' + e.message });
    }
  }
}
process.exit();
