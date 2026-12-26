# Move a Notion export into MetanoiaDocs

**Imported pages and databases are shared with your team.** Remove private pages and unrelated files first. Notion permissions do not transfer.

1. In Notion, export the page as Markdown & CSV, including subpages and files.
2. If the download contains another zip, extract the outer zip. Choose the archive containing the Markdown and CSV files.
3. Open Home → Import → Notion and select that archive. Each import creates a fresh copy. Repeating it creates duplicates.
4. Check the summary and unresolved links. Open the new folder to inspect the pages. Each database has a page linking to its project.

Relative links, referenced attachments and nested pages use the Markdown importer. Review the preview before confirming. CSV-only archives become databases. In mixed archives, a Notion ID suffix or a matching folder of row pages identifies a database. Other referenced CSV files remain downloadable attachments, even when their names end in _all.csv. Unreferenced files are skipped. To import a plain CSV as a project, put it in a separate CSV-only archive. When a filtered CSV and its complete _all.csv copy are present, the complete copy wins. The column with the most distinct matching row pages supplies row titles. For ties or no matches, the importer uses Name or Title, then the first column. Remaining values become text. A Markdown page in the matching database folder attaches to a row when the title matches uniquely. Ambiguous pages remain separate.

Views, permissions, comments, live formulas and relations are not recreated. Keep the original for comparison. One upload accepts up to 100 MB compressed, 100 databases and 2,000 rows total. Each CSV can have up to 100 columns and 5 MB.
