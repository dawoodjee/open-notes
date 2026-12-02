/*
 * TipTap format for checkboxes (TaskItem / Checkbox extension output):
 *   <ul data-type="checkboxList">
 *     <li data-checked="true|false" data-type="checkboxItem">
 *       <label><input type="checkbox" checked="checked"><span></span></label>
 *       <div><p>…</p></div>
 *     </li>
 *   </ul>
 *
 * Native format for checkboxes:
 *   <ul data-type="checkbox">
 *     <li>…</li>
 *     <li checked>…</li>
 *   </ul>
 */
const isList = (n: Node) =>
  n.nodeType === Node.ELEMENT_NODE &&
  ['UL', 'OL'].includes((n as Element).tagName.toUpperCase());

/*
 * Nested lists (listNesting.ts): an item may end in one nested list,
 *   native  <li>a<ul>…</ul></li>
 *   TipTap  <li …><label>…</label><div><p>a</p><ul>…</ul></div></li>
 * so only the text BEFORE the nested list is the item's paragraph. Nodes are
 * moved rather than re-serialised through innerHTML, which keeps nested lists
 * attached so the outer loop still reaches them.
 */
export function checkboxHtmlForTiptap(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  doc.querySelectorAll('ul[data-type="checkbox"]').forEach((ul) => {
    ul.setAttribute('data-type', 'checkboxList');

    Array.from(ul.children).forEach((li) => {
      if (li.tagName.toUpperCase() !== 'LI') return;
      li.setAttribute('data-type', 'checkboxItem');

      if (li.hasAttribute('checked')) {
        li.setAttribute('data-checked', 'true');
        li.removeAttribute('checked');
      } else {
        li.setAttribute('data-checked', 'false');
      }

      const p = doc.createElement('p');
      for (const node of Array.from(li.childNodes)) {
        if (isList(node)) break;
        p.appendChild(node);
      }
      li.insertBefore(p, li.firstChild);
    });
  });

  return doc.body.innerHTML;
}

export function checkboxHtmlFromTiptap(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  doc.querySelectorAll('ul[data-type="checkboxList"]').forEach((ul) => {
    ul.setAttribute('data-type', 'checkbox');
  });

  // Innermost first, so an outer item is rebuilt from already-converted children.
  Array.from(doc.querySelectorAll('li[data-type="checkboxItem"]'))
    .reverse()
    .forEach((li) => {
      if (li.getAttribute('data-checked') === 'true') {
        li.setAttribute('checked', '');
      }
      li.removeAttribute('data-type');
      li.removeAttribute('data-checked');

      const div = Array.from(li.children).find(
        (c) => c.tagName.toUpperCase() === 'DIV'
      );
      const parts: Node[] = [];
      if (div) {
        const p = Array.from(div.children).find(
          (c) => c.tagName.toUpperCase() === 'P'
        );
        if (p) parts.push(...Array.from(p.childNodes));
        parts.push(...Array.from(div.children).filter(isList));
      }
      li.replaceChildren(...parts);
    });

  return doc.body.innerHTML.replace(/checked=""/g, 'checked');
}
