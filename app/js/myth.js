// The names in Pantheon come from mythology. This file says where each comes from and what it stands for here, and
// puts a small (i) button beside the name wherever it is a page's title. Pressing it opens a short note under the
// title; the same words are the hover text of the name in the tabs and the side menu.
// Uses main.js's el. Loaded before main.js; watchMythTitles() is called once the page exists.
'use strict';

const MYTH = {
  'Pantheon': { from: 'Greek', origin: 'In Greek, "all the gods": the name of a temple for every god at once, and of the gods of a people taken together.',
    theme: 'The whole planner: every module under one roof, each named for a figure whose domain matches its job.' },
  'Hephaestus': { from: 'Greek', origin: 'The smith of the Olympian gods, who made their weapons and armour at his forge.',
    theme: 'The forge: where you put a build together and see what it does.' },
  'Ebisu': { from: 'Japanese', origin: 'One of the Seven Lucky Gods: the god of fishermen and merchants, shown with a fishing rod and a sea bream, who brings honest trade and a good catch.',
    theme: 'Trade: your standing with every syndicate, what your fish, gems and medallions are worth, and what the shops sell.' },
  'Athena': { from: 'Greek', origin: 'Goddess of wisdom and of war fought with strategy, as opposed to Ares\' war of rage.',
    theme: 'War: enemies, what a build does to them, and choosing the right tool for a fight.' },
  'Ganesha': { from: 'Hindu', origin: 'The elephant-headed god who removes obstacles and is called on at the start of any undertaking.',
    theme: 'Paths: your goals, what stands between you and them, and the way through.' },
  'Kairos': { from: 'Greek', origin: 'The spirit of the right moment: opportunity that must be seized as it passes, as opposed to Chronos, time that simply runs.',
    theme: 'Timing: resets, cycles, and what in the world is worth doing right now.' },
  'Heimdall': { from: 'Norse', origin: 'The watchman of the gods, who sits at the end of the rainbow bridge, needs less sleep than a bird, and sees and hears everything that comes.',
    theme: 'The watch: what the game is doing at this moment.' },
  'Iris': { from: 'Greek', origin: 'Goddess of the rainbow, who carries the gods\' messages between heaven and earth.',
    theme: 'The way out: the Warframe websites on your list, in a browser of their own.' },
  'Lachesis': { from: 'Greek', origin: 'One of the three Fates (the Moirai). Clotho spins the thread of a life, Lachesis measures it out and allots each person their share, Atropos cuts it.',
    theme: 'Fortune: drops, chances and luck: what your runs gave you against what they should have.' },
  'Muninn': { from: 'Norse', origin: 'One of Odin\'s two ravens; the name means "memory". The ravens fly over the world each day and return to tell him what they saw.',
    theme: 'Memory: everything your account holds.' },
  'Norns': { from: 'Norse', origin: 'The three women at the foot of the world tree who shape fate: Urd, Verdandi and Skuld, often read as what was, what is becoming, and what shall be.',
    theme: 'Timeline: what changed in your account, and when.' },
  'Thoth': { from: 'Egyptian', origin: 'The ibis-headed god of writing and reckoning, who records the verdict when a heart is weighed against the feather of truth.',
    theme: 'Judgement: weighing a build and saying honestly how good it is.' },
  'Omoikane': { from: 'Japanese (Shinto)', origin: 'The god of wisdom and good counsel, whom the other gods ask for a plan; it was his plan that drew the sun goddess Amaterasu out of her cave.',
    theme: 'Counsel: suggestions and comparisons: what to do next, and why.' },
  'Seshat': { from: 'Egyptian', origin: 'Goddess of writing, measuring and record keeping, who kept the royal accounts and marked out the ground for temples.',
    theme: 'The ledger: what things cost, what is held, and what comes in and goes out.' },
  'Janus': { from: 'Roman', origin: 'The two-faced god of beginnings, endings, doorways and passages, who looks back and forward at once; January, the door of the year, is named for him.',
    theme: 'Your stats: the week, month and year behind you, and all time.' },
  'Mitra': { from: 'Vedic (India)', origin: 'The god of friendship, of promises kept and of agreements between people; his name means "friend", and he keeps the bonds that hold people together.',
    theme: 'Friends: the accounts your friends share with you, and how yours compares.' },
  'Lugh': { from: 'Irish', origin: 'A hero-god of the Tuatha De Danann, called Samildanach, "skilled in every art"; he was let into Tara because no one else there had all the skills at once.',
    theme: 'Mastery: how far your account has come, across everything.' },
  'Mímir': { from: 'Norse', origin: 'The wise one whose well under the world tree holds knowledge; Odin gave an eye to drink from it, and still asks Mímir\'s head for advice.',
    theme: 'Knowledge: the game data everything else works from.' },
  'Huginn': { from: 'Norse', origin: 'Odin\'s other raven; the name means "thought". With Muninn it flies out each day and brings back the news.',
    theme: 'News: what Digital Extremes has announced and changed.' },
  'Bragi': { from: 'Norse', origin: 'The god of poetry and of the skalds, who told the tales of gods and heroes in the halls of Asgard.',
    theme: 'Videos: the YouTube channels and videos you follow, sorted your way.' },
  'Daedalus': { from: 'Greek', origin: 'The craftsman of Crete who built the Labyrinth, a maze of rooms and passages so cunning that he could barely find his own way out.',
    theme: 'Level tiles: the rooms the game builds its levels from, and how they join.' },
  'Hermes': { from: 'Greek', origin: 'The messenger of the gods, who crosses every border and guides travellers between worlds.',
    theme: 'Connections: where Pantheon\'s data comes from and how it gets here.' },
  'Prometheus': { from: 'Greek', origin: 'The Titan whose name means "forethought", who stole fire for mankind; his brother Epimetheus, "afterthought", acted first and thought later.',
    theme: 'Foresight: a warning before you do something that cannot be undone.' }
};

let mythOpen = '';   // the name whose note is open, so it stays open when a page redraws itself

function mythText(name) {
  const m = MYTH[name];
  return m ? name + ' (' + m.from + '). ' + m.origin + ' In Pantheon: ' + m.theme : '';
}

// The (i) button and, when open, the note. Returns [button, note or null].
function mythParts(name) {
  const m = MYTH[name];
  if (!m) return [null, null];
  const open = mythOpen === name;
  const button = el('button', { class: 'info-dot', type: 'button', 'aria-label': 'About the name ' + name, 'aria-expanded': String(open),
    onclick: () => { mythOpen = open ? '' : name; decorateMythTitle(true); } }, 'i');
  const note = open ? el('div', { class: 'info-note', role: 'note' },
    el('p', {}, el('b', {}, 'Where the name comes from (' + m.from + '): '), m.origin),
    el('p', {}, el('b', {}, 'What it stands for here: '), m.theme)) : null;
  return [button, note];
}

// Puts the button beside the page's title (the first h1 in the page area) when the title is one of the names.
function decorateMythTitle(redo) {
  const main = document.getElementById('main');
  const h1 = main && main.querySelector('h1');
  if (!h1) return;
  const name = (h1.dataset.mythName || h1.textContent || '').trim();
  if (!MYTH[name]) return;
  if (h1.dataset.mythName && !redo) return;
  h1.dataset.mythName = name;
  for (const old of main.querySelectorAll('.info-dot, .info-note')) old.remove();
  const [button, note] = mythParts(name);
  // (2026-12-26) What the page is for leads, as in the sidebar; the god's name stands beside it, smaller.
  const page = typeof PantheonPages !== 'undefined' ? PantheonPages.all().find(p => p.name === name && p.menu && p.menu !== name) : null;
  if (page) h1.replaceChildren(page.menu, ' ', el('span', { class: 'page-myth' }, name));
  h1.append(' ', button);
  if (note) h1.after(note);
}

// Pages redraw themselves in several places, so the title is watched instead of every page being changed.
function watchMythTitles() {
  const main = document.getElementById('main');
  if (!main || typeof MutationObserver === 'undefined') return;
  new MutationObserver(() => decorateMythTitle(false)).observe(main, { childList: true });
  decorateMythTitle(false);
}
