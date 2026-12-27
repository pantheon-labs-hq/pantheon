# Pantheon's colors

The default look, gold on night blue, is Pantheon's official one (chosen 2026-12-26). The app, the website, the forms, the
Discord server, the bot's cards and dashboard, and every promotional picture use these values. The other themes are a player's
own choice inside the app and are not used outside it.

In the app the values are the first block of `app/css/themes.css`. Change them there and here together.

## Surfaces

| Name | Value | For |
| --- | --- | --- |
| Night | `#0B1022` | The page. At the top it may start from `#0F1630`. Also the inside of a field. |
| Panel | `#141C36` | Cards and windows |
| Raised | `#1F2A4A` | Ordinary buttons, chips, the row or tab that is selected |
| Line | `#2B3761` | Borders and dividers |
| Field line | `#3A4878` | The border of a field |

## Words

| Name | Value | For |
| --- | --- | --- |
| Ivory | `#F3EDE0` | Titles and text |
| Mist | `#A9B2CC` | Second lines, labels, notes |
| Ink | `#171204` | Words on gold, green, orange or red |

## Colors with one job each

| Name | Value | For |
| --- | --- | --- |
| Gold | `#C9A24A` | What can be pressed, what is selected, how far something is, the brand |
| Bright gold | `#F3D27A` | The same under the mouse, the selected tab's words, the outline of what has the keyboard |
| Green | `#6FCE9B` | Done, working |
| Orange | `#F0A35C` | Needs a look |
| Red | `#F58A78` | Went wrong, or deletes something |
| Blue | `#8FB0FF` | A hint, neither good nor bad |

Charts, in this order: `#C9973A`, `#5B8DEF`, `#2FA37C`, `#D9683C`, `#9A86EA`, `#D5628F`, and `#7C86A6` for "other".

## Rules

1. Gold is never plain decoration on a page of the app: if it is gold, it can be pressed, is selected, or shows progress. Promotional pictures may use more of it (figures, frames, large titles) on the same navy.
2. A state is never told by color alone. It has a word or a sign too.
3. No pattern, glow or picture behind words.
4. One filled gold button for the main action of a section, or the chosen one in a row of choices. Others are Raised, and a button that deletes has a red outline.
5. Corners: 8 pixels on cards, 6 on buttons, fields and tabs.
6. The serif face (Palatino Linotype, else Georgia) is for the name "Pantheon" and a page's title. Everything else is Segoe UI, or the system's own plain face, in ordinary letters: no spaced capitals.
7. Words need a contrast of 4.5 : 1 or more. On Night, Panel and Raised, every word color above has at least 5.9 : 1.
