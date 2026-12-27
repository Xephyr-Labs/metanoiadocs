# Move a Notion export into MetanoiaDocs

**Only you see the preview.** The server reads the zip in memory to prepare it. Cancel to discard the preview. No pages, folders, attachments or projects are saved until you share.

1. In Notion, export the page as Markdown & CSV, including subpages and files.
2. If the download contains another zip, extract the outer zip. Choose the archive containing the Markdown and CSV files.
3. Open Home → Import → Notion and select the archive. Review page titles, project columns, linked rows, attachments, skipped files and unresolved links. A complete database can include rows hidden in a filtered view.
4. Remove private material from the archive before sharing. Notion permissions do not transfer. Check the box and choose **Share with team** to publish the whole import to everyone in the workspace. The pages and files are saved together. A failed upload creates no partial workspace.

## Repeats and undo

Selecting the same export again reports that it was shared. Renaming the zip or changing compression does not create a second copy. The check covers identical file paths and contents across the workspace since this feature was installed. Changing an internal path or file makes a different export, which can duplicate individual pages. A server restart during review requires reopening the preview.

Choose **Undo** after sharing, or select the original zip again under Import → Notion and choose **Undo import**. Only the person who shared it can undo. Undo moves pages and folders to Trash and archives projects. It stops if imported pages, rows or project settings have changed, including when an editor has saved new page state. After undo, reopen the preview to share again.

**Shared attachments stay available after undo.** Other documents may use these files. Undo cannot recall content that teammates have seen or copied.

## What transfers

Relative links, referenced attachments and nested pages use the Markdown importer. Review the preview before confirming. CSV-only archives become databases. In mixed archives, a Notion ID suffix or a matching folder of row pages identifies a database. Other referenced CSV files remain downloadable attachments, even when their names end in _all.csv. Unreferenced files are skipped. To import a plain CSV as a project, put it in a separate CSV-only archive. When a filtered CSV and its complete _all.csv copy are present, the complete copy wins. The column with the most distinct matching row pages supplies row titles. For ties or no matches, the importer uses Name or Title, then the first column. Remaining values become text. A Markdown page in the matching database folder attaches to a row when the title matches uniquely. Ambiguous pages remain separate.

Views, permissions, comments, live formulas and relations are not recreated. Keep the original for comparison. One upload accepts up to 100 MB compressed, 100 databases and 2,000 rows total. Each CSV can have up to 100 columns and 5 MB.
