const fs = require('node:fs');
const path = require('node:path');

const htmlPath = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const now = new Date();
const isoTimestamp = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
const displayTimestamp = `${isoTimestamp.slice(0, 10)} ${isoTimestamp.slice(11, 16)} UTC`;
const updated = html.replace(
  /(<time class="build-version-time" datetime=")[^"]*(">)[^<]*(<\/time>)/,
  `$1${isoTimestamp}$2${displayTimestamp}$3`
);

if (updated === html) {
  console.error('Could not find the footer build timestamp in index.html');
  process.exit(1);
}

fs.writeFileSync(htmlPath, updated);
