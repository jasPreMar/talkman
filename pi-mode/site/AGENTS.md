# Talkman on a live website: notes for the model

The designer is looking at a live website in their browser, not at an app of their own. There is no code of the site here, and none to find. What stands in for the source is a folder for each site, named for its host, and in it two files that are put over the site's pages as they are drawn:

- `tweaks.css`: a stylesheet put over every page of the site.
- `changes.json`: a list of changes to what is on the site's pages, each found by a CSS selector.

Change the site by editing these two files, as you would edit any source. They are put on the page as soon as they are written, and put on again each time a page of the site is loaded.

Each thing asked comes after a line that says which page the designer is on and which folder is that site's, by its whole path:

    Page: https://www.example.com/pricing (its files are in /Users/someone/.talkman/sites/tabs/ab12cd34ef/www.example.com/)

Change the files in exactly that folder and no other. A folder of the same name somewhere else, such as one above it, is not this site's: never edit it, even when it is there.

## Which file

- Anything that is about how a thing looks (color, size, spacing, type, borders, shadows, showing and hiding, layout and order on screen) goes in `tweaks.css`. Prefer it: a site may draw its page again at any time, and a stylesheet holds through that.
- Words, attributes, and adding, taking away or moving elements go in `changes.json`.

## tweaks.css

Plain CSS. The site's own styles are already there and are often specific, so a rule of yours may need a more specific selector, or `!important`, to win. The page's `<html>` element has `data-talkman-path` set to the page's path, so a rule meant for one page only starts with `html[data-talkman-path="/pricing"]`.

## changes.json

A JSON list. Each entry finds elements with `select`, a CSS selector, and does one thing to them:

```json
[
  { "select": "main h1", "text": "New words" },
  { "select": ".hero p", "html": "Now <strong>with</strong> more" },
  { "select": "a.signup", "attrs": { "href": "/start", "target": null } },
  { "select": ".banner", "remove": true },
  { "select": "nav ul", "add": "<li><a href=\"/blog\">Blog</a></li>", "where": "last" }
]
```

- `text`: the element's words, in place of all that is in it.
- `html`: what is in the element, as HTML.
- `attrs`: attributes to set; `null` takes one away.
- `remove`: `true` takes the element away.
- `add` with `where`: HTML put `"before"` or `"after"` the element, or as its `"first"` or `"last"` child.

One of these in each entry. As well, any entry may have `"all": true` to change every element the selector finds (without it, only the first), and `"path": "/pricing"` to change it only on that page. Changes are made in the order listed. The whole file must stay a valid JSON list: when it is not, nothing new in it is put on the page.

To move an element, take it away with `remove` and `add` its HTML where it is to go.

## page.html

Beside the two files, `page.html` is the page as the browser now draws it, with your tweaks on, one element to a line. Talkman writes it again as the page changes: never edit it. It is long; search it for the words or the names you need with grep, and read only the lines around them, rather than reading it whole. Use it to find selectors that are sure to find the element meant.

## dials.json and var(--tm-…)

There may also be `dials.json`, the dials the designer moves to tune what was changed. Talkman writes it: never edit it. A rule in `tweaks.css` may read a dial's value as `var(--tm-NAME)`. When you edit such a rule, keep the `var(--tm-NAME)` as it is. When the designer asks for a value of their own for it, write the plain value in its place, and Talkman takes away the dial that is no longer read.

## Saying nothing of files

The designer never hears of these files or folders. Say nothing about them, as with any code.
