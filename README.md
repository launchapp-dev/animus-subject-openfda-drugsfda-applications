# animus-subject-openfda-drugsfda-applications

Animus subject backend for openFDA Drugs@FDA application records.

The plugin queries the openFDA Drugs@FDA endpoint, maps drug approval applications into Animus subjects, and supports local filtering by status, assignee, labels, and update time.

## Configuration

All settings are optional.

| Environment variable | Description |
| --- | --- |
| `OPENFDA_DRUGSFDA_SEARCH` | openFDA Drugs@FDA search expression. Defaults to `openfda.brand_name:Advil`. |
| `OPENFDA_DRUGSFDA_DRUG` | Local drug-name filter applied after fetch. |
| `OPENFDA_DRUGSFDA_SPONSOR` | Local sponsor-name filter applied after fetch. |
| `OPENFDA_DRUGSFDA_APPLICATION_TYPE` | Local application-type filter such as NDA, ANDA, or BLA. |
| `OPENFDA_DRUGSFDA_API_URL` | API base URL. Defaults to `https://api.fda.gov`. |
| `OPENFDA_DRUGSFDA_LOCAL_QUERY` | Local text query applied after fetch. |
| `OPENFDA_DRUGSFDA_LIMIT` | Maximum records to fetch, 1-1000. Defaults to `50`. |

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```

## Install

```bash
animus plugin install launchapp-dev/animus-subject-openfda-drugsfda-applications
```
