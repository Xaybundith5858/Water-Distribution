// Builds docs/manual/User-Manual-LO.pdf from cover.html + manual.html.
// Usage: node docs/manual/build-pdf.js <path-to-playwright-module> [chromium-executable]
// Needs Python with pypdf (pip install pypdf) for the table-of-contents page numbers and the merge.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { chromium } = require(process.argv[2] || 'playwright');

const dir = __dirname;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-'));
const out = path.join(dir, 'User-Manual-LO.pdf');
const url = (f) => 'file:///' + path.join(dir, f).replace(/\\/g, '/');

const footer = `<div style="width:100%;font-family:'Lao UI','Phetsarath OT','Segoe UI';font-size:8px;color:#5d6b82;padding:0 15mm;display:flex;justify-content:space-between;">
  <span>ຄູ່ມືການໃຊ້ງານ · ລະບົບບໍລິຫານໂຮງງານນ້ຳດື່ມ ຈະເລີນຊັບ · v1.0</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

function python(code, ...args) {
  return execFileSync('python', ['-c', code, ...args], { encoding: 'utf8' });
}

// Fill the TOC: chapters (section[data-toc]) and their h2[data-toc2]; add an invisible marker to each h2
async function buildToc(page, pages) {
  return page.evaluate((pg) => {
    const rows = [];
    let ci = 0;
    document.querySelectorAll('section[data-toc]').forEach((s) => {
      const no = s.querySelector('.ch-no')?.textContent.trim() || '';
      const cm = s.querySelector('h1 .mk').textContent;
      rows.push(`<div class="row l1"><span class="cn">${no}</span><span>${s.dataset.toc}</span><span class="dots"></span><span class="pg">${pg[cm] ?? '00'}</span></div>`);
      s.querySelectorAll('h2[data-toc2]').forEach((h, j) => {
        let mk = h.querySelector('.mk');
        if (!mk) { mk = document.createElement('span'); mk.className = 'mk'; mk.textContent = `ZZH${ci}X${j}ZZ`; h.appendChild(mk); }
        const label = h.firstChild.textContent.trim();
        rows.push(`<div class="row l2"><span>${label}</span><span class="dots"></span><span class="pg">${pg[mk.textContent] ?? '00'}</span></div>`);
      });
      ci += 1;
    });
    document.getElementById('toc').innerHTML = rows.join('');
  }, pages);
}

async function renderBody(page, pages, file) {
  await page.goto(url('manual.html'));
  await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 30000 });
  const ready = await page.evaluate(() => document.body.dataset.ready);
  if (ready !== '1') throw new Error('mermaid ' + ready);
  await page.evaluate(() => document.fonts.ready);
  await buildToc(page, pages);
  await page.waitForTimeout(300);
  await page.pdf({ path: file, format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer, margin: { top: '16mm', bottom: '18mm', left: '15mm', right: '15mm' } });
}

(async () => {
  const browser = await chromium.launch(process.argv[3] ? { executablePath: process.argv[3] } : {});
  const page = await browser.newPage();
  const cover = path.join(tmp, 'cover.pdf');
  const body = path.join(tmp, 'body.pdf');

  await page.goto(url('cover.html'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.pdf({ path: cover, format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });

  // Pass 1: find which page each marker lands on (page numbers are counted from the body, like the footer)
  await renderBody(page, {}, body);
  const found = JSON.parse(python(`
import sys, re, json
from pypdf import PdfReader
r = PdfReader(sys.argv[1]); m = {}
for i, p in enumerate(r.pages):
    for k in re.findall(r'ZZ[A-Z0-9X]+ZZ', p.extract_text() or ''):
        m.setdefault(k, i + 1)
print(json.dumps(m))`, body));
  // Pass 2 with real numbers (TOC length is the same, so pages do not move)
  await renderBody(page, found, body);
  await browser.close();

  const info = JSON.parse(python(`
import sys, json
from pypdf import PdfReader, PdfWriter
w = PdfWriter()
for f in sys.argv[1:3]:
    w.append(PdfReader(f))
w.add_metadata({'/Title': 'User Manual - Water Plant Management System (Lao)', '/Author': 'Charoen Sap water plant', '/Subject': 'User manual v1.0'})
with open(sys.argv[3], 'wb') as fh:
    w.write(fh)
print(json.dumps({'pages': len(w.pages)}))`, cover, body, out));
  console.log(JSON.stringify({ out, pages: info.pages, markers: Object.keys(found).length }));
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error(e.message.split('\n')[0]); process.exit(1); });
