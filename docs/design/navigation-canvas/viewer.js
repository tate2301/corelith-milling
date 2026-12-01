// Canvas viewer for the Corelith navigation design export.
// Reads project/canvas.json and lays every board out at its canvas position.

const stage = document.getElementById("stage");
const world = document.getElementById("world");
const rail = document.getElementById("rail");
const jump = document.getElementById("jump");
const meta = document.getElementById("meta");
const zoomLabel = document.getElementById("zoom-label");

const CAPTION = 23; // caption height + gap above each board
const PAD = 48;

const view = { zoom: 1, x: 0, y: 0, mode: "fit" };
let sections = [];
let current = null; // { id, name, boards, notes, bounds }
const queue = [];
let active = 0;
const MAX_LOADS = 3;
let sweepTimer = 0;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function load() {
  fetch("./project/canvas.json")
    .then((response) => {
      if (!response.ok) throw new Error(`canvas.json: ${response.status}`);
      return response.json();
    })
    .then(boot)
    .catch((error) => {
      document.getElementById("empty").hidden = false;
      document.getElementById("empty").textContent = `Could not load the canvas: ${error.message}`;
      console.error(error);
    });
}

function boot(canvas) {
  const named = canvas.pages || [];
  sections = named.map((page) => ({
    id: page.id,
    name: page.name,
    boards: canvas.artboards.filter((board) => (board.page || "nav") === page.id),
    notes: (canvas.annotations || []).filter((note) => (note.page || "nav") === page.id),
  }));

  meta.textContent = `${canvas.artboards.length} boards · ${sections.length} sections`;

  rail.innerHTML = "";
  for (const section of sections) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = section.id;
    button.innerHTML = `<span>${section.name}</span><span class="count">${section.boards.length}</span>`;
    button.addEventListener("click", () => go(section.id));
    rail.append(button);
  }

  const rule = document.createElement("hr");
  rail.append(rule);
  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = "Drag to pan · ⌘/Ctrl + scroll to zoom · F to fit. Every board opens full size from its ↗ link.";
  rail.append(hint);

  const start = location.hash.replace("#", "") || sections[0].id;
  go(sections.some((section) => section.id === start) ? start : sections[0].id);
}

function go(id) {
  const section = sections.find((item) => item.id === id);
  if (!section) return;

  queue.length = 0;
  active = 0;
  current = section;

  for (const button of rail.querySelectorAll("button")) {
    button.setAttribute("aria-current", String(button.dataset.id === id));
  }

  if (location.hash !== `#${id}`) history.replaceState(null, "", `#${id}`);

  const boards = section.boards;
  jump.innerHTML = "";
  boards.forEach((board, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = `${String(index + 1).padStart(2, "0")} · ${board.title || board.file}`;
    jump.append(option);
  });
  jump.value = "0";
  jump.disabled = boards.length === 0;

  world.innerHTML = "";

  const minX = Math.min(...boards.map((board) => board.x), ...section.notes.map((note) => note.x)) - PAD;
  const minY = Math.min(...boards.map((board) => board.y - CAPTION), ...section.notes.map((note) => note.y)) - PAD;
  const maxX = Math.max(...boards.map((board) => board.x + board.w), ...section.notes.map((note) => note.x + noteWidth(note))) + PAD;
  const maxY = Math.max(...boards.map((board) => board.y + board.h), ...section.notes.map((note) => note.y + 90)) + PAD;

  section.bounds = { minX, minY, width: maxX - minX, height: maxY - minY };
  world.style.width = `${section.bounds.width}px`;
  world.style.height = `${section.bounds.height}px`;

  const fragment = document.createDocumentFragment();

  for (const note of section.notes) {
    const heading = document.createElement("p");
    heading.className = "note";
    heading.textContent = note.text;
    heading.style.left = `${note.x - minX}px`;
    heading.style.top = `${note.y - minY}px`;
    heading.style.width = `${noteWidth(note)}px`;
    fragment.append(heading);
  }

  section.items = [];
  boards.forEach((board, index) => {
    const figure = document.createElement("figure");
    figure.className = "board";
    figure.style.left = `${board.x - minX}px`;
    figure.style.top = `${board.y - CAPTION - minY}px`;
    figure.style.width = `${board.w}px`;

    const caption = document.createElement("figcaption");
    caption.className = "cap";
    caption.innerHTML = `<span class="num">${String(index + 1).padStart(2, "0")}</span><span class="title"></span><a class="open" target="_blank" rel="noreferrer" title="Open full size">↗</a>`;
    caption.querySelector(".title").textContent = board.title || board.file;
    const link = caption.querySelector(".open");
    link.href = `project/${board.file}`;
    link.title = `Open ${board.file}`;

    const frame = document.createElement("div");
    frame.className = "frame";
    frame.style.height = `${board.h}px`;
    frame.innerHTML = `<div class="pending"></div><div class="shield"></div>`;

    figure.append(caption, frame);

    frame.querySelector(".shield").addEventListener("dblclick", () => focusBoard(index));

    fragment.append(figure);
    section.items.push({ board, frame, index, loaded: false, queued: false });
  });

  world.append(fragment);

  scheduleSweep();
  view.mode = "fit";
  fit();
  // A whole section rarely fits readably; when it does not, land on the first
  // board at a legible scale and leave F for the overview.
  if (view.zoom < 0.4) focusBoard(0);
}

function noteWidth(note) {
  return Math.min(note.maxW || note.w || 600, 900);
}

// Load boards that are on or near the visible canvas, nearest first. Runs on
// every pan, zoom and section change; the transform makes getBoundingClientRect
// the reliable measure.
function scheduleSweep() {
  clearTimeout(sweepTimer);
  sweepTimer = setTimeout(sweep, 120);
}

function sweep() {
  if (!current?.items) return;
  const rect = stage.getBoundingClientRect();
  const margin = 700;
  const centreX = rect.left + rect.width / 2;
  const centreY = rect.top + rect.height / 2;
  const candidates = [];

  for (const item of current.items) {
    if (item.loaded || item.queued) continue;
    const box = item.frame.getBoundingClientRect();
    const near =
      box.bottom > rect.top - margin &&
      box.top < rect.bottom + margin &&
      box.right > rect.left - margin &&
      box.left < rect.right + margin;
    if (!near) continue;
    const dx = (box.left + box.right) / 2 - centreX;
    const dy = (box.top + box.bottom) / 2 - centreY;
    candidates.push({ item, distance: dx * dx + dy * dy });
  }

  candidates.sort((a, b) => a.distance - b.distance);
  for (const { item } of candidates) {
    item.queued = true;
    queue.push(item);
  }
  pump();
}

function pump() {
  while (active < MAX_LOADS && queue.length > 0) {
    const item = queue.shift();
    if (item.loaded) continue;
    item.loaded = true;
    active += 1;

    const iframe = document.createElement("iframe");
    iframe.src = `project/${item.board.file}`;
    iframe.title = item.board.title || item.board.file;
    iframe.setAttribute("scrolling", "no");

    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      active -= 1;
      pump();
    };
    iframe.addEventListener("load", done);
    setTimeout(done, 5000);

    item.frame.prepend(iframe);
    item.frame.querySelector(".pending")?.remove();
  }
}

function apply() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
  zoomLabel.textContent = `${Math.round(view.zoom * 100)}%`;
  scheduleSweep();
}

function fit() {
  if (!current?.bounds) return;
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const scale = clamp(Math.min((width - 32) / current.bounds.width, (height - 32) / current.bounds.height), 0.02, 1);
  view.zoom = scale;
  view.x = (width - current.bounds.width * scale) / 2;
  view.y = (height - current.bounds.height * scale) / 2;
  view.mode = "fit";
  apply();
}

function zoomAt(factor, clientX, clientY) {
  const rect = stage.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  const wx = (px - view.x) / view.zoom;
  const wy = (py - view.y) / view.zoom;
  view.zoom = clamp(view.zoom * factor, 0.02, 2);
  view.x = px - wx * view.zoom;
  view.y = py - wy * view.zoom;
  view.mode = "manual";
  apply();
}

function zoomCentre(factor) {
  const rect = stage.getBoundingClientRect();
  zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function focusBoard(index) {
  const item = current?.items?.[index];
  if (!item) return;
  const rect = stage.getBoundingClientRect();
  const { board } = item;
  const scale = clamp(
    Math.min((rect.width - 80) / board.w, (rect.height - 120) / (board.h + CAPTION), 1),
    0.06,
    1,
  );
  view.zoom = scale;
  view.x = (rect.width - board.w * scale) / 2 - (board.x - current.bounds.minX) * scale;
  view.y = (rect.height - (board.h + CAPTION) * scale) / 2 - (board.y - CAPTION - current.bounds.minY) * scale;
  view.mode = "manual";
  apply();

  const figure = item.frame.closest(".board");
  figure.classList.add("is-target");
  setTimeout(() => figure.classList.remove("is-target"), 1600);
  jump.value = String(index);
}

/* ---------- interaction ---------- */

let drag = null;

stage.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  drag = { x: event.clientX, y: event.clientY, viewX: view.x, viewY: view.y, moved: false };
  stage.setPointerCapture(event.pointerId);
  stage.classList.add("dragging");
});

stage.addEventListener("pointermove", (event) => {
  if (!drag) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
  view.x = drag.viewX + dx;
  view.y = drag.viewY + dy;
  view.mode = "manual";
  apply();
});

const endDrag = (event) => {
  if (!drag) return;
  drag = null;
  stage.classList.remove("dragging");
  if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
};

stage.addEventListener("pointerup", endDrag);
stage.addEventListener("pointercancel", endDrag);

stage.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      zoomAt(Math.exp(-event.deltaY * 0.0022), event.clientX, event.clientY);
      return;
    }
    view.x -= event.deltaX;
    view.y -= event.deltaY;
    view.mode = "manual";
    apply();
  },
  { passive: false },
);

document.getElementById("zoom-in").addEventListener("click", () => zoomCentre(1.25));
document.getElementById("zoom-out").addEventListener("click", () => zoomCentre(0.8));
document.getElementById("fit").addEventListener("click", fit);
document.getElementById("actual").addEventListener("click", () => {
  const rect = stage.getBoundingClientRect();
  const scale = 1;
  const centreX = (rect.width / 2 - view.x) / view.zoom;
  const centreY = (rect.height / 2 - view.y) / view.zoom;
  view.zoom = scale;
  view.x = rect.width / 2 - centreX * scale;
  view.y = rect.height / 2 - centreY * scale;
  view.mode = "manual";
  apply();
});

jump.addEventListener("change", () => focusBoard(Number(jump.value)));

window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLSelectElement) return;
  if (event.metaKey || event.ctrlKey) return;
  switch (event.key) {
    case "=":
    case "+":
      zoomCentre(1.25);
      break;
    case "-":
      zoomCentre(0.8);
      break;
    case "0":
      document.getElementById("actual").click();
      break;
    case "f":
    case "F":
      fit();
      break;
    case "ArrowLeft":
      view.x += 80;
      apply();
      break;
    case "ArrowRight":
      view.x -= 80;
      apply();
      break;
    case "ArrowUp":
      view.y += 80;
      apply();
      break;
    case "ArrowDown":
      view.y -= 80;
      apply();
      break;
    default:
      return;
  }
  event.preventDefault();
});

window.addEventListener("resize", () => {
  if (view.mode === "fit") fit();
});

window.addEventListener("hashchange", () => {
  const id = location.hash.replace("#", "");
  if (id && id !== current?.id) go(id);
});

load();
