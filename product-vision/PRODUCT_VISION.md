# BoligScreen Product Vision

## Core Identity

BoligScreen is primarily a rental property screening and financial analysis tool.

The application exists to help investors quickly identify, compare and rank rental properties based on objective financial performance and long-term wealth creation.

The core question the app should answer is:

> How effectively does this property build wealth over time?

BoligScreen is not primarily:

* a qualitative AI advisor
* a real estate marketing summary tool
* a due diligence platform by default
* a long-document analysis tool by default

Due diligence exists only as an optional advanced workflow.

---

## Main Workflow

The main workflow is:

1. Upload a FINN listing PDF or paste FINN listing text.
2. Extract objective property data.
3. Estimate only missing financial assumptions.
4. Calculate financial metrics.
5. Rank properties based on financial performance.

The normal screening workflow should be fast, cheap and token-efficient.

Full sales prospectuses, condition reports and other long documents should not be analyzed unless the user explicitly enters the Due Diligence workflow.

---

## Objective Data First

The app should prioritize objective data extracted from listings and documents.

Examples:

* Address
* Postcode
* Municipality
* Property type
* Ownership type
* Asking price
* Total purchase price
* Closing costs
* Shared debt
* Monthly shared costs
* Municipal fees
* Area
* Bedrooms
* Year built
* Energy rating if available

Objective data should always be preferred over AI assumptions.

If objective data is available, AI should not estimate it.

---

## AI Usage Philosophy

AI should be used only when necessary.

In the main screening workflow, AI should estimate only missing assumptions needed for financial calculations.

Examples:

* Conservative rent
* Likely rent
* Optimistic rent
* Electricity paid by landlord
* Annual maintenance
* Annual insurance
* Expected annual price growth

AI should not generate long qualitative investment opinions in the main screening workflow.

AI-generated qualitative risk analysis belongs in the optional Due Diligence workflow only.

---

## Main Financial Logic

The app should be able to produce the same type of financial insight as the existing Excel investment model.

The goal is not to copy the Excel layout exactly, but to reproduce the investment logic.

The app should clearly show:

* Rental income
* Operating expenses
* Financing costs
* Taxes where relevant
* Monthly cash flow
* Annual cash flow
* Loan repayment
* Equity growth
* Property value development
* Return on invested equity
* Leverage development

The app must always separate liquidity metrics from wealth-building metrics.

Cash flow and equity creation are different concepts and must not be merged into one unclear number.

---

## Core Investment Metrics

The app should prioritize these metrics:

### Monthly Cash Flow

Net monthly cash flow after:

* rental income
* operating expenses
* taxes where relevant
* financing costs

### Annual Cash Flow

Annualized net cash flow.

### Return on Invested Equity

Return based on invested equity.

This should reflect the combined effect of:

* net cash flow
* principal repayment
* estimated appreciation

### Loan-to-Value

Total debt relative to property value.

### Equity Ratio

Investor equity relative to property value.

### Tenant Coverage Ratio

Measures how much of the annual mortgage payment is covered by the tenant.

Formula:

Annual net rent / Annual mortgage payment

Annual net rent should account for:

* gross rental income
* operating expenses
* taxes where relevant

Annual mortgage payment should include:

* interest
* principal repayment

### Annual Equity Growth

Annual increase in investor equity from:

* principal repayment
* property appreciation

### Releasable Equity

Estimated equity that could theoretically be released through refinancing while staying within the configured maximum loan-to-value ratio.

Example formula:

(Property value × max allowed LTV) - remaining debt

### Portfolio Value Development

Estimated property value and equity development over time.

This can be shown as a property-level projection first.

Portfolio-level functionality may be added later, but should not dominate the current version.

---

## Property Detail Page

The dashboard should answer:

> Which properties deserve attention?

The property detail page should answer:

> How does this specific property create wealth over time?

The detail page should include a more detailed financial breakdown inspired by the Excel model.

It should show:

* Initial purchase assumptions
* Financing assumptions
* Income assumptions
* Expense assumptions
* Monthly results
* Annual results
* Debt repayment
* Property value growth
* Equity development
* Cash flow development
* Return on invested equity

The detail page should include a year-by-year projection table.

Suggested columns:

* Year
* Property value
* Remaining debt
* Loan-to-value
* Equity in property
* Gross rental income
* Operating expenses
* Net rental income
* Interest paid
* Principal repaid
* Annual cash flow
* Annual equity growth
* Releasable equity

---

## Dashboard Ranking Philosophy

The dashboard ranking should be based primarily on quantitative financial metrics.

The score should be driven by:

* Tenant coverage ratio
* Monthly cash flow
* Annual cash flow
* Return on invested equity
* Annual equity growth
* Loan-to-value
* Releasable equity

The score should not be primarily driven by:

* AI opinions
* qualitative commentary
* long-form risk assessments
* marketing text from listings

---

## Optional Due Diligence Workflow

Due diligence is a separate optional workflow.

It should only run when the user explicitly uploads additional documents and starts the analysis.

Examples of optional documents:

* Sales prospectus
* Condition report
* HOA / borettslag documents
* Valuation report
* Other supporting PDFs

Due diligence may include:

* Technical risk
* Legal risk
* HOA/borettslag risk
* Hidden future costs
* Questions for broker
* Renovation needs
* Buy / Hold / Avoid recommendation

Due diligence should not be required for normal property screening.

Due diligence results may be displayed separately, but should not silently override the main financial model.

---

## Token Efficiency

The normal screening workflow must remain cheap and efficient.

Do not send full sales prospectuses or long documents to Claude unless the user explicitly runs the Due Diligence workflow.

For normal FINN screening:

* Extract objective fields locally when possible
* Send only short structured data to AI
* Ask AI only for missing financial assumptions
* Keep AI responses short and structured

---

## Product Guardrail

This file is the product guardrail.

Before making major changes, always check whether the change supports this vision.

If a requested change conflicts with this product vision, stop and ask the user explicitly:

> This change may conflict with the current product vision because [reason]. Do you want me to proceed anyway?

Never silently change the core direction of the app.

Never turn the main workflow into a qualitative AI due diligence tool by default.

Never merge optional due diligence into the main screening workflow unless explicitly approved.
