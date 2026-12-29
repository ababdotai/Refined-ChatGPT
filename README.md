<p align="center">
  <img src="docs/brand/logo.svg" width="88" height="88" alt="">
</p>
<h1 align="center">Refined ChatGPT</h1>
<p align="center"><strong>Good answers shouldn’t get lost in long chats.</strong><br>
  Find a prompt, jump to a section and add notes to the passages you save. Copy a passage or a full reply to Markdown or Feishu.</p>
<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>　
  <a href="https://github.com/ababdotai/Refined-ChatGPT/releases/download/v0.11.0/Refined-ChatGPT-v0.11.0.zip">Download for Chrome v0.11.0</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#add-a-note-to-a-passage">Add a note</a> ·
  <a href="#find-and-export-excerpts-across-chats">Excerpt library</a> ·
  <a href="https://github.com/ababdotai/Refined-ChatGPT/releases/latest">Release notes</a>
</p>

**New in v0.11.0** — Filter excerpts by color and annotation style, sort by chapter or note time, and adjust panel transparency. You can also save passages across formulas, citations and lists.

In **Gemini**, select text to see **Save excerpt** and **Add note** alongside **Ask Gemini**. Look for **Copy as Markdown** and **Copy to Feishu** at the end of the reply. If the page has no suitable menu or there isn't enough room, the controls appear separately.

Support for Gemini, Claude, Kimi and DeepSeek is experimental. Signed-in layouts may differ from the offline examples. Side chats and excerpts from thinking summaries are specific to ChatGPT.

<img src="docs/screenshots/answer-outline-en.png" width="100%" alt="The answer outline points to “1.25 or 1.78 seconds?” on the left. The reply shows a chart, three marked passages and copy buttons. Five excerpts are grouped by prompt on the right.">

*Captured in Chrome with the extension running on a local recreation of ChatGPT and a sample chat.*

## Find a prompt, then jump to a section

Eight turns in, you want to revisit why the median was a better fit. Hover over the list icon or turn counter on the right to open the [chat outline](docs/screenshots/outline-en.png). Search for **median** and click the third prompt, or use the arrows to move one turn at a time.

The **answer outline** on the left follows the current reply. Click **1.25 or 1.78 seconds?** to jump straight to the conclusion. The outline highlights each section as you scroll. When space is tight, click the outline icon to expand it. It stays open as you click in the chat or jump between sections. Click the double chevron to collapse it.

**Side chats** have their own navigation. Click the list icon next to **…** to jump to a heading. Use the arrows on the right edge to move between prompts, or hover over the counter to search them. After saving text or a diagram, click the bookmark below the counter to see your excerpts and jump back to the source. Your place in the main chat stays the same.

**Jump back while ChatGPT is still writing.** The outline stays visible while ChatGPT thinks or searches. New headings fade in as they appear in the reply. You can revisit section one while ChatGPT writes section three. If the finished reply has no headings, the outline disappears.

<a href="docs/screenshots/streaming-outline-en.gif">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/streaming-outline-en.png">
    <img src="docs/screenshots/streaming-outline-en.gif" width="100%" alt="As ChatGPT writes a guide to page speed, eight headings appear in the left outline with nested sections and a highlight on the current one.">
  </picture>
</a>

- **Compare answers.** Pin the outline and drag its left edge to resize it. Double-click the edge to reset it. When space is tight, hover over the icons at the bottom to see their labels.
- **Pick up where you left off.** The outline keeps prompts as they load. When you refresh or return to a chat, it restores the local list and merges newly loaded prompts.
- **Find older turns.** Choose **Scan chat** to scroll up from the bottom, collect prompts and return to your reading position when possible. Scroll manually to interrupt. The scan can miss turns that ChatGPT never loads.

In **Outline settings**, drag **Panel transparency** to the right to see the chat behind Prompts and Excerpts. The background starts fully opaque at 0%. The text in the panel stays opaque as you adjust the slider.

Choose **Fast** or **Smooth** jumps in the same menu. Width, transparency and jump preferences apply across chats on the same platform. You can pause or clear the cache for just the current chat.

## Save passages, tables and diagrams by prompt

Select text in a prompt or reply and click **Save excerpt**. The default mark is a pale green highlight. You can save a passage while the reply is still streaming. The button appears first in ChatGPT’s selection menu or next to the selected text if the menu is absent.

**Spotted a useful line while ChatGPT was thinking?** Select the visible text and save it. Search for **Thinking** in Excerpts to find it again. Clicking the excerpt tries to expand the original thinking summary. If ChatGPT changes or removes that passage, you can still read the text you saved.

Hover over the button to choose a highlight, underline, wavy underline or strikethrough in five colors. Choosing a style or color saves it immediately.

<img src="docs/screenshots/excerpts-en.png" width="100%" alt="The selection toolbar offers four styles and five colors. The panel groups five saved passages by prompt, retaining their colors and marks.">

Hover over the **bookmark** to search by prompt or passage. Click a heading to revisit the question, or click an excerpt to jump to the exact phrase. It briefly lights up so you can find it on the page.

Click **Sort and filter** at the right of the search box to combine colors and annotation styles with a keyword search. Excerpts are grouped by prompt by default. Choose chapter order to follow the conversation, or sort notes newest or oldest first. Notes added later use the time you first wrote them. Other entries use the excerpt's save time. Undated excerpts appear last when sorting by time.

The controls start collapsed. A green dot indicates a filter or a change in sort order. **Reset** restores the defaults and keeps your search text. Narrow panels automatically use tighter spacing and smaller indents.

Want to keep a flowchart? Click the **bookmark** beside **…** in the diagram toolbar or in the top right of a generated image. It turns blue when saved. Click it again to remove the excerpt. In **Excerpts**, search for a diagram label or image description and click the thumbnail or caption to jump back to the original.

Click the **bookmark** beside **Copy table** to save the whole table. Search for a cell to bring its row and column into the preview. Hover to see the full table or click to jump back to it. You can also highlight text in an individual cell independently.

You can bookmark code blocks, display equations, recognized SVG and Canvas charts, audio, video and generated file links. Hover over an item to find the bookmark when it has no toolbar. Tables and code blocks capture what you see when you click. Search equations by TeX when available. Audio, video and file bookmarks store only a label and location. They cannot recover an expired download.

Long excerpts show the first 60 characters followed by an ellipsis. Hover over a shortened excerpt to read the full passage in a scrollable pop-up. Click either the excerpt or the pop-up to jump to the original text. In **Outline settings → Excerpt preview**, choose a different limit or show the full text. Search checks the entire passage and shows the words around the match.

Click the **A** beside an excerpt to change its style. [Select the same passage again](docs/screenshots/remove-en.png) to **Remove excerpt**. Selecting part of it or the same words elsewhere lets you save a separate excerpt.

<p align="center">
  <img src="docs/screenshots/search-en.png" width="32%" alt="Search by keyword and keep the original turn numbers">
  <img src="docs/screenshots/settings-en.png" width="32%" alt="Smooth jumps and per-chat cache controls">
  <img src="docs/screenshots/style-en.png" width="32%" alt="Edit the style and color of a saved excerpt">
</p>

## Add a note to a passage

One slow visit pushed the average page load time up to 1.78 seconds. Was it on a mobile network? Save the question with the numbers so you know what to check next.

1. Select text in a prompt or reply and click **Add note** beside **Save excerpt**. Type in the small popover next to the selection.
2. Click **Save** or press `⌘ Enter` or `Ctrl Enter`. Your note appears beside the marked passage. If space is tight, only the note icon appears. Hover over the passage or the icon to read the full note. Click the note to edit it.
3. Search for **mobile network** in the **Excerpts** panel. Click the note below the passage to edit it, or click the passage to jump back to the original. If you forget which chat it came from, search the **Excerpt library** across all five sites.

<img src="docs/screenshots/gemini-notes-en.png" width="100%" alt="The Gemini example shows Add note beside Save excerpt and Ask Gemini. The right panel shows a note about mobile networks beneath the highlighted sentence.">

*Captured in Chrome with the extension running on a local Gemini example. The conversation and site controls are simulated.*

You can also add a note to an existing excerpt with the icon below the trash can. The panel stays open while you type. Each excerpt holds one note. Choose **Delete note** to keep the passage and its mark. Copying a single excerpt leaves your note out. To share it, select **Include my notes** when exporting.

## Find and export excerpts across chats

Remember a table that compared interaction times, but forgot which chat it came from? Search for “interaction” in the **Excerpt library**. Open the card to see the matching cell, or choose **Go to original** to reopen the chat and locate the table.

<img src="docs/screenshots/library-en.png" width="100%" alt="The library shows 14 excerpts from six example chats. Filters by type, color and conversation sit beside highlights, tables, a diagram and code.">

- **Open the library** from **Dashboard** below More in ChatGPT’s left sidebar (the bird with a star), **Open library** in the Excerpts panel, or the extension icon in Chrome’s toolbar.
- **Find a passage** with `⌘ K`, `Ctrl K` or `/`. Search excerpts, your notes, chat names and available prompt previews. Filter by type, color or chat. When you have excerpts from several sites, click a platform name to filter by site and click again to clear it. Switch between grid and list views, then open a card and use the arrow keys to browse.
- **Choose what to export** from the whole library, the filtered results or a selection across chats. Use **Review selection** to check your picks. You can leave out chat titles and links before sharing.
- **Delete excerpts** with the trash icon on a card, list row or open excerpt. For several items, click **Select**, choose the excerpts and click **Delete selected**. Selections carry over when you change filters. Confirming permanently removes the local excerpts, their notes and their marks. Your original messages and outline cache stay intact.
- **Copy or download** Markdown, offline HTML, CSV, JSON or plain text. To paste several excerpts into a document, choose HTML in the [export dialog](docs/screenshots/library-export-en.png) and click **Copy rich text**. For a PDF, choose **Print / PDF** and save from the print dialog.

The library reads saved excerpts from the current Chrome profile. Older excerpts may lack dates or links to a side chat’s parent, but you can still read them.

## Copy one equation or the whole reply

**For one equation**, hover over it and click **Copy formula source**. You get TeX without delimiters, ready for a Feishu `/eq` field. The button appears when the source is available.

<p align="center">
  <img src="docs/screenshots/formula-en.png" width="49%" alt="Hover over an equation to copy its TeX">
  <img src="docs/screenshots/formats-en.png" width="49%" alt="Choose images or code for equations and diagrams and set a default in the Feishu menu">
</p>

**For a document**, wait for the reply to finish and use the buttons below it. Select a passage within that reply first to copy just that part.

| Destination | Click | What you get |
| --- | --- | --- |
| Notes or a code repository | **Copy as Markdown** | Headings, lists, tables, fenced code, and available TeX and Mermaid source |
| Feishu Docs, for editing | **Copy to Feishu** (initially **Equations and diagrams as code**) | Rich text, indented code and editable source for equations and diagrams when available. |
| Feishu Docs, for appearance | **Up arrow → Equations and diagrams as images** | Display equations and diagrams as images where possible. Their contents are not editable. |

In the **Feishu copy menu**, click the option text to use it once or check the box to make it the default. Copying a full reply may briefly open a Mermaid diagram’s source view, then restore the preview. Feishu decides how to interpret pasted content. Native equation and diagram editing remains unverified.

**Citations** stay clickable in Markdown. Both Feishu modes put paragraph-end source URLs on separate lines and keep links short within sentences, lists and tables. To create a web card, select a citation on its own and click **Copy to Feishu** to copy the URL. After pasting, choose [Display as → Card view](https://www.feishu.cn/hc/en-US/articles/024005464952-insert-web-links-in-docs) if Feishu offers it for that site.

In long replies, **Equations and diagrams as images** may briefly scroll to load Mermaid previews, then return to your reading position. Scrolling manually stops this process. If a diagram can’t be copied as an image, its source or a notice stays in its place.

<details>
<summary>Preview the copied rich text and Mermaid source</summary>

<img src="docs/preview-en.png" width="100%" alt="Two sample replies with equations, code and a diagram next to the rich text and Markdown received by the offline demo.">

The local demo shows what the extension copies. Feishu may format it differently when you paste.

</details>

## Installation

1. Download [Refined-ChatGPT-v0.11.0.zip](https://github.com/ababdotai/Refined-ChatGPT/releases/download/v0.11.0/Refined-ChatGPT-v0.11.0.zip) and extract it.
2. Open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked**, and choose the folder containing `manifest.json`.
3. Refresh any open chat tabs and open a conversation. Controls follow Chrome’s interface language, using Simplified Chinese for Chinese locales and English otherwise. Light and dark themes are supported.

**Upgrading?** Copy any unsent drafts and tab-only excerpts first. Extract the ZIP over the original extension folder, click **Reload** on the existing extension at `chrome://extensions`, then refresh your chat tabs. Keep the same Chrome profile, extension and folder to retain access to your saved excerpts.

**Can’t save an excerpt after an update?** Once the extension has loaded, refresh the affected chat tab, select the passage again and save it. One tab refresh usually suffices.

**Try it offline.** Extract the [source ZIP](https://github.com/ababdotai/Refined-ChatGPT/archive/refs/tags/v0.11.0.zip) and open [tests/outline.html](tests/outline.html) in Chrome for navigation and highlighting, or [tests/index.html](tests/index.html) to preview copied content. The demo leaves your system clipboard untouched.

## Privacy and local data

The extension runs only on top-level HTTPS pages at `chatgpt.com`, `chat.openai.com`, `gemini.google.com`, `claude.ai`, `www.kimi.com` and `chat.deepseek.com`. It matches all paths on those hosts so it can detect navigation into a chat without a page reload. Gemini adds one host and requires no new browser API permissions.

Preferences, outlines, excerpts and notes are stored locally by platform. The library opens in its own extension tab and searches across all five platforms. The extension needs no API key. It never uploads conversations or notes, reads from your clipboard or takes over standard copy shortcuts.

Starting with v0.8.0, the extension records when you save a new excerpt. It can keep a short chat title when outline caching is enabled, or a parent chat ID for side chats. Exports omit cached prompt previews. HTML and JSON can include available thumbnails. Original files stay in the source chat.

For regular chats, the extension caches prompt previews and their locations in your browser profile by default. Only items you choose to save appear in Excerpts. For images, the extension stores a location, a short caption and an optional thumbnail locally. It keeps neither the original file nor its temporary URL. If the browser cannot create a thumbnail, you can still click the caption to jump back. In detected temporary chats, Incognito windows and pages without a chat ID, the outline, excerpts and notes last only for the current page. Private modes without a recognizable URL or page indicator may be treated as ordinary chats.

**Deleting a chat online leaves local records in place.** To clear both, remove your excerpts first, then choose **Clear and turn off for this chat** in outline settings. Clearing the outline alone leaves your excerpts intact.

[Permissions](extension/manifest.json) · [Development and verification](docs/development.md) · [v0.8.0 offline test results](docs/test-results.txt)
