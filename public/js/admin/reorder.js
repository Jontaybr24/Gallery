// Reordering a container's children: drag and drop with a mouse, plus move(item, -1 | 1) for buttons
// (touch screens have no drag and drop). After any change, onReorder(ids) gets the new order of ids.
//   const reorder = makeReorderable(grid, { itemSelector, idOf, onReorder, axis: 'x' | 'y' });
//   reorder.move(item, -1);
export function makeReorderable(container, { itemSelector, idOf, onReorder, axis = 'y' }) {
  const items = () => [...container.querySelectorAll(itemSelector)];
  const order = () => items().map(idOf);
  let dragged = null;
  let before = '';

  for (const item of items()) item.draggable = true;

  container.addEventListener('dragstart', (event) => {
    const item = event.target.closest(itemSelector);
    if (!item) return;
    dragged = item;
    before = order().join();
    item.classList.add('dragging');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', idOf(item)); // Firefox only starts a drag when data is set
  });

  container.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const target = event.target.closest(itemSelector);
    if (!target || target === dragged) return;
    const box = target.getBoundingClientRect();
    const after = axis === 'x' ? event.clientX > box.left + box.width / 2 : event.clientY > box.top + box.height / 2;
    container.insertBefore(dragged, after ? target.nextSibling : target);
  });

  container.addEventListener('drop', (event) => {
    if (dragged) event.preventDefault();
  });

  container.addEventListener('dragend', () => {
    if (!dragged) return;
    dragged.classList.remove('dragging');
    dragged = null;
    if (order().join() !== before) onReorder(order());
  });

  return {
    move(item, delta) {
      const neighbor = delta < 0 ? item.previousElementSibling : item.nextElementSibling;
      if (!neighbor) return;
      if (delta < 0) neighbor.before(item);
      else neighbor.after(item);
      onReorder(order());
    },
  };
}
