// Rules for the browser code that no browser is needed to check: every color lives in theme.css,
// and every import in public/js points at a file and a name that exist (so a typo is caught here).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

const rel = (file) => path.relative(PUBLIC_DIR, file);
const read = (file) => fs.readFileSync(file, 'utf8');
const files = filesUnder(PUBLIC_DIR);

describe('theme', () => {
  it('keeps every color in css/theme.css, as variables', () => {
    const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
    const offenders = files
      .filter((file) => /\.(css|js|html)$/.test(file) && rel(file) !== path.join('css', 'theme.css'))
      .filter((file) => literal.test(read(file)))
      .map(rel);
    assert.deepEqual(offenders, []);
  });

  it('defines the eight colors of the design spec in theme.css', () => {
    const theme = read(path.join(PUBLIC_DIR, 'css', 'theme.css'));
    const spec = {
      '--bg': '#140d1f', '--surface': '#1f1530', '--surface-raised': '#2a1d40', '--accent': '#a678ff',
      '--accent-strong': '#8b5cf6', '--text': '#ece6f7', '--text-muted': '#a99cc0', '--border': '#3a2a55',
    };
    for (const [name, value] of Object.entries(spec)) {
      assert.match(theme, new RegExp(`${name}\\s*:\\s*${value}\\b`, 'i'), `${name} should be ${value}`);
    }
  });
});

describe('browser modules', () => {
  const modules = files.filter((file) => file.endsWith('.js'));

  function exportsOf(file) {
    const source = read(file);
    const names = new Set();
    for (const m of source.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/g)) names.add(m[1]);
    for (const m of source.matchAll(/export\s*\{([^}]*)\}/g)) {
      for (const part of m[1].split(',')) names.add(part.trim().split(/\s+as\s+/).pop());
    }
    return names;
  }

  it('imports only files that exist and names that they export', () => {
    const problems = [];
    for (const file of modules) {
      const source = read(file);
      for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
        const target = path.resolve(path.dirname(file), m[2]);
        if (!fs.existsSync(target)) {
          problems.push(`${rel(file)}: ${m[2]} does not exist`);
          continue;
        }
        const available = exportsOf(target);
        for (const name of m[1].split(',').map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
          if (!available.has(name)) problems.push(`${rel(file)}: ${m[2]} does not export ${name}`);
        }
      }
      for (const m of source.matchAll(/import\s*\(\s*'([^']+)'\s*\)/g)) {
        if (!fs.existsSync(path.resolve(path.dirname(file), m[1]))) problems.push(`${rel(file)}: ${m[1]} does not exist`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('keeps every file small enough to read at a glance', () => {
    const long = files
      .filter((file) => /\.(css|js|html)$/.test(file))
      .filter((file) => read(file).split('\n').length > 300)
      .map(rel);
    assert.deepEqual(long, []);
  });
});
