# Report Template

This template turns plain text answers into a styled strategy document with:
- Cover page
- Question pages
- Author page (at the end)

## Scalable Folder Structure

```text
data/
  companies/
    swiggy/
      company.json
      questions/
        Q01.txt
        Q02.txt
        ...
      assets/
        author-photo.jpg
index.html
script.js
styles.css
```

## Start Locally

```bash
python3 -m http.server 8080
```

Open:

- `http://localhost:8080/index.html?company=swiggy&bundle=all&frontPages=1&strictBreaks=1`

## URL Patterns

- Full company report:
  - `?company=swiggy&bundle=all&frontPages=1`
- Company default (loads all configured questions):
  - `?company=swiggy`
- Single question:
  - `?company=swiggy&q=Q03`
- Explicit file list (ordered):
  - `?company=swiggy&files=Q01.txt,Q02.txt,Q03.txt&frontPages=1`

Optional:

- `&author=Ashish%20Gayakwar`
- `&authorImage=data/companies/swiggy/assets/author-photo.jpg`
- `&theme=executive` (applies executive visual style across loaded questions)

Legacy links still work:
- `?file=Q1.txt`
- `?bundle=swiggy`

## Company Config (`company.json`)

`company.json` controls cover, author defaults, and file ordering:

```json
{
  "slug": "swiggy",
  "name": "Swiggy",
  "deckTag": "SWIGGY STRATEGY",
  "cover": {
    "kicker": "Product Casebook",
    "title": "Swiggy Product Strategy Compendium",
    "subtitle": "..."
  },
  "author": {
    "name": "Ashish Gayakwar",
    "role": "AI PRODUCT LEADER",
    "image": "data/companies/swiggy/assets/author-photo.jpg",
    "linkedin": "linkedin.com/in/ashishgayakwar"
  },
  "questions": {
    "dir": "data/companies/swiggy/questions",
    "files": ["Q01.txt", "Q02.txt"]
  }
}
```

## Supported content patterns

- Numbered sections: `1. Title`, `2. Title`
- Bullet lists: `- item`
- Numbered lists: `1) item` or `1. item`
- Q/A blocks:
  - `Q: ...`
  - `A: ...`
- Markdown-style tables:

```text
| Column A | Column B |
| :--- | :--- |
| Value 1 | Value 2 |
```

- One-line callouts:

```text
Strategic Question: How can we increase LTV without heavy discounting?
Final Estimate: ~517,000 orders per hour on average.
Risk: Over-indexing on discounts can hurt long-term margin.
```

- Explicit styled blocks:

```text
[[TEXT BLOCK: Strategic Context]]
This section explains market dynamics and why the metric matters.
[[/TEXT BLOCK]]

[[CALLOUT: metric|North Star]]
Customer lifetime value uplift with stable contribution margin.
[[/CALLOUT]]
```

- Explicit chart blocks (full control):

```text
[[CHART: grouped-bar|City Tier Order Mix]]
| Tier | Weekday | Weekend |
| :--- | ---: | ---: |
| Tier 1 | 420 | 560 |
| Tier 2 | 260 | 340 |
| Tier 3 | 140 | 190 |
[[/CHART]]
```

Also supported inside `[[CHART]]`:
- `labels: A, B, C` + `values: 10, 20, 30`
- multiple `series: Name | 10, 20, 30`
- JSON payload (`labels` + `series`)
- chart types: `bar`, `grouped-bar`, `line`, `donut`, `pie`

- Auto-chart from markdown tables:
  - Table blocks are scored and high-signal ones are auto-rendered as charts.
  - Explicit `[[CHART]]` blocks always take priority in their section.
  - Auto-selection is capped per section/per question to avoid clutter.

- Highlight blocks and inline highlights:

```text
[[HIGHLIGHT: Key Insight]]
This is a high-priority point you want to emphasize in the report.
[[/HIGHLIGHT]]

Use ==inline highlight== inside normal text when needed.
```

## Print to PDF

Use browser print (`Ctrl/Cmd + P`) and save as PDF. Print styling is already included.

## Chart tuning (optional query params)

- `&autoCharts=0` disables auto-chart from tables
- `&chartMinScore=72` raises selection threshold
- `&chartPerQuestion=2` limits auto-charts per question
- `&chartPerSection=1` limits auto-charts per section
- `&chartGlobalCap=30` limits total auto-charts across the loaded deck
