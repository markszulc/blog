/*
 * Lyrics Block
 * Sets a few lines of a song as a pull-out verse, one line per row of type.
 *
 *   | Lyrics                                   |
 *   | Chorus                                   |  <- optional label row
 *   | I'm Buck Atom, standing tall on 66       |
 *   | Yellow hat on a glass helmet, ...        |
 *
 * Lines can be separate rows, separate paragraphs in one cell, or soft
 * line breaks (Shift+Enter) in one cell. With two or more rows, a short
 * first row (under 40 characters, no line breaks) is used as the label.
 */

const splitLines = (cell) => {
  // Soft breaks arrive as <br>; paragraphs as <p>. Normalise both to lines.
  const html = cell.innerHTML
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n');
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  return tmp.textContent.split('\n').map((l) => l.trim()).filter(Boolean);
};

export default function decorate(block) {
  const cells = [...block.children].map((row) => row.firstElementChild).filter(Boolean);

  let label = '';
  if (cells.length > 1) {
    const first = cells[0];
    const text = first.textContent.trim();
    if (text.length < 40 && !first.querySelector('br') && first.querySelectorAll('p').length <= 1) {
      label = text;
      cells.shift();
    }
  }

  const lines = cells.flatMap(splitLines);

  const quote = document.createElement('blockquote');
  quote.className = 'lyrics-body';
  if (label) {
    const eyebrow = document.createElement('p');
    eyebrow.className = 'lyrics-label';
    eyebrow.textContent = label;
    quote.append(eyebrow);
  }
  const verse = document.createElement('p');
  verse.className = 'lyrics-lines';
  lines.forEach((line, i) => {
    const span = document.createElement('span');
    span.className = 'lyrics-line';
    span.textContent = line;
    verse.append(span);
    if (i < lines.length - 1) verse.append(document.createElement('br'));
  });
  quote.append(verse);

  block.replaceChildren(quote);
}
