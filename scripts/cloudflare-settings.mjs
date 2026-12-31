// Hands the website's build settings to the build on GitHub (.github/workflows/deploy-website.yml).
// They are kept as variables of the GitHub environment "cloudflare-website", which only the `staging` branch may use.
// All of them are values the finished site shows to every browser anyway (VITE_...): real secrets never belong here.
import { appendFileSync } from 'node:fs';

const all = JSON.parse(process.env.ALL_VARS ?? '{}');
let count = 0;
for (const [name, value] of Object.entries(all)) {
   if (!name.startsWith('VITE_')) continue;
   if (/[\r\n]/.test(value)) throw new Error(`cloudflare-settings: ${name} has a line break`);
   appendFileSync(process.env.GITHUB_ENV, `${name}=${value}\n`);
   count += 1;
}
// 29 on 2027-01-01. Far fewer = the wrong environment, and the site would be built dead.
if (count < 25) throw new Error(`cloudflare-settings: only ${count} site settings found`);
console.log(`cloudflare-settings: ${count} site settings`);
