/*
 * Iterations Block
 * Shows the attempts it took to get somewhere, as numbered cards, with the
 * final attempt marked as the one that stuck.
 *
 *   | Iterations                                                  |
 *   | Cinematic space-rock | What it was / the prompt | Verdict   |
 *   | 70s prog power trio  | ...                      | Nope      |
 *   | Post-metal rock opera| ...                      | The one!  |
 *
 * Columns: title | detail | verdict (detail and verdict are optional).
 * A leading "1." / "2)" in the title is dropped; cards are numbered for you.
 * Variant "no-pick" turns off the highlight on the last card.
 */

export default function decorate(block) {
  const rows = [...block.children];
  const list = document.createElement('ol');
  list.className = 'iterations-list';

  rows.forEach((row, index) => {
    const [titleCell, detailCell, verdictCell] = [...row.children];
    if (!titleCell) return;

    const li = document.createElement('li');
    li.className = 'iterations-item';

    const num = document.createElement('span');
    num.className = 'iterations-num';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = String(index + 1).padStart(2, '0');

    const title = document.createElement('p');
    title.className = 'iterations-title';
    title.textContent = titleCell.textContent.trim().replace(/^\d+\s*[.)]\s*/, '');

    li.append(num, title);

    if (detailCell && detailCell.textContent.trim()) {
      const detail = document.createElement('p');
      detail.className = 'iterations-detail';
      detail.textContent = detailCell.textContent.trim();
      li.append(detail);
    }

    if (verdictCell && verdictCell.textContent.trim()) {
      const verdict = document.createElement('p');
      verdict.className = 'iterations-verdict';
      verdict.textContent = verdictCell.textContent.trim();
      li.append(verdict);
    }

    list.append(li);
  });

  const items = list.querySelectorAll('.iterations-item');
  if (items.length && !block.classList.contains('no-pick')) {
    const pick = items[items.length - 1];
    pick.classList.add('is-pick');
    const badge = document.createElement('span');
    badge.className = 'iterations-badge';
    badge.textContent = 'The keeper';
    pick.querySelector('.iterations-num').after(badge);
  }

  block.replaceChildren(list);
}
