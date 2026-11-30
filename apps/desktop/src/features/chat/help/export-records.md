---
id: export-records
title: Exporting records
summary: Saves a period of activity as a CSV or JSON file in Downloads, from Privacy & Data.
settings: [settings.privacy.exportTitle]
card: control
keywords: [내보내기, 내보내, 내보낼, 뽑아, 다운로드, 백업, 엑셀, csv, json, 파일로, export, download, backup, excel, spreadsheet, exportar, descargar, exporter, exportieren, エクスポート, 导出]
sources: [app ExportRecordsModal.tsx, app translations settings.exportRecords.*]
---
## What it does

[[setting:settings.privacy.exportTitle]] saves a period of activity from this computer as a file in Downloads. Each activity is one row with its time, app, site, window title and category. Window titles and addresses stay in the file, so check it before sharing it.

## How

The Export button opens a dialog. Choose a period (Today, Last 7 days, Last 30 days, All time, or a custom range) and a format:

- **CSV** for spreadsheets. Excel and Numbers read Korean and other non-Latin titles correctly.
- **JSON** for code.

With device sync on, rows from the person's other computers are included and labeled with that computer's name.

## Common questions

- *Can I export from Chat?* The Export button under the answer opens the same dialog. Chat does not write the file itself.
- *Can I open it in Excel?* Yes, choose CSV.
- *An export request is not a summary request.* When someone asks to export, open the dialog instead of summarizing records in Chat.
