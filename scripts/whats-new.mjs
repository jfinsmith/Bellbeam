// Writes public/whatsnew.json: the short "What's new" note the app shows the first time it opens after an update.
// When ANTHROPIC_API_KEY is set (the release build on GitHub), Claude Haiku turns this version's CHANGELOG section into
// a few plain-language lines. Without a key, or if anything about that call fails, the changelog bullets are used as they are.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');

function section(v) {
  const lines = changelog.split('\n'), start = lines.findIndex(l => l.trim() === `## ${v}`);
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}
const notes = section(version);
const bullets = text => text.split('\n').map(l => l.trim()).filter(l => /^[-*•]\s+/.test(l)).map(l => l.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').trim()).filter(Boolean);
const fallback = { version, headline: '', items: bullets(notes).slice(0, 8), by: 'changelog' };

const SYSTEM = `You write the short "What's new" note shown inside Bellbeam, a Mac app that general contractors, superintendents and estimators use to mark up and measure construction drawings (PDFs). Readers are busy construction people, not software people.

You are given the release notes for one version. Write:
- First line: one plain sentence, at most 18 words, saying what this update is mainly about.
- Then 2 to 5 bullets, each starting with "- ", each at most 22 words, most useful change first.

Rules: use only what the release notes say; never invent a feature, a number or a benefit. Say what the user can now do and where to find it (button, menu or shortcut) when the notes give it. Plain words, no marketing language, no exclamation marks, no emoji, no headings, no markdown other than the "- " bullets. Leave out internal or technical details that a user would not notice. Output only the sentence and the bullets.`;

async function withHaiku() {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  const res = await client.messages.create({
    model: 'claude-haiku-5-5', max_tokens: 4000, output_config: { effort: 'low' }, system: SYSTEM,
    messages: [{ role: 'user', content: `Release notes for Bellbeam ${version}:\n\n${notes}` }],
  });
  if (res.stop_reason !== 'end_turn') throw new Error(`stopped with ${res.stop_reason}`);
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean), items = bullets(text);
  const headline = lines.find(l => !/^[-*•]\s+/.test(l)) || '';
  // accept only a well-formed note; anything odd falls back to the changelog as written
  if (items.length < 1 || items.length > 6 || items.some(i => i.length > 240) || headline.length > 200 || /[<>]/.test(text)) throw new Error('unexpected format');
  return { version, headline, items, by: 'haiku' };
}

let out = fallback;
if (!notes) console.log(`whats-new: no CHANGELOG section for ${version}; the popup will be skipped for this version`);
else if (!process.env.ANTHROPIC_API_KEY) console.log('whats-new: no ANTHROPIC_API_KEY, using the changelog bullets as written');
else {
  try { out = await withHaiku(); console.log(`whats-new: written by Claude Haiku (${out.items.length} bullets)`); }
  catch (e) { console.log(`whats-new: Haiku call did not produce a usable note (${e.message}); using the changelog bullets as written`); }
}
fs.mkdirSync(path.join(root, 'public'), { recursive: true });
fs.writeFileSync(path.join(root, 'public', 'whatsnew.json'), JSON.stringify(out, null, 2));
