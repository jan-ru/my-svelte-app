# my-svelte-app

[![CI](https://github.com/jan-ru/my-svelte-app/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jan-ru/my-svelte-app/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/jan-ru/my-svelte-app?include_prereleases&sort=date)](https://github.com/jan-ru/my-svelte-app/releases)
[![API docs](https://img.shields.io/badge/API%20docs-TypeDoc-blue)](https://my-svelte-app-docs.pages.dev/)

A [SvelteKit](https://svelte.dev/docs/kit) app on Vercel that compares valuation multiples from the [NYU Stern](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/data.html) industry datasets in public, and, behind Sign in with Google, shows a company's financials and values it against peers.

## Pages

In the order of the menubar:

- **Explore**
  - **Countries** and **Industries** (`/countries`, `/industries`): each one's share of the global total, as a treemap and ranked bars. [More](docs/pages.md#countries-and-industries)
  - **Companies** (`/companies`): the companies behind an industry, with filters. [More](docs/pages.md#companies)
  - **Find Industry** (`/classification`): link SBI 2025 codes to the Damodaran industries, in both directions. [More](docs/pages.md#industry-classification)
- **Multiples** (`/`): pick 1-4 multiples, regions and industries and compare them as grouped bar charts or as tables, with the selection shown as chips. Every selection is in the URL. [More](docs/pages.md#multiples)
- **Financials** (`/financials`, Google login): income statement, balance sheet and cash flow for the last 5 years, plus ratios, estimates, news and prices, from FMP, Yahoo Finance or Eulerpool. [More](docs/financials.md#using-the-financials-page)
- **Valuation** (`/financials/valuation`, Google login): values one company with multiples against peers picked by hand, with a football-field chart. [More](docs/financials.md#using-the-valuation-page)
- **Client** (`/financials/client`, Google login, only for people who may use it): one client's valuation settings, opened from and saved into its own KvK extract PDF; the server stores nothing. [More](docs/financials.md#client-page-financialsclient)
- **About**: the app and its sources in short.
- **Settings** (`/settings`, the gear icon, administrators only): choose which pages each person may use; it produces the `PAGE_ACCESS` value to set on the host. [More](docs/pages.md#settings)

Anonymous visitors see a cached default view of the public pages. Signing in with Google unlocks the interactive versions of the pages you have been given: administrators (`ADMIN_EMAILS`) get every page, everyone else the pages `PAGE_ACCESS` grants them ([details](docs/pages.md#public-and-logged-in), [ADR-015](docs/adr/0015-page-access-from-the-environment.md)).

## Quick start

Node.js 26.x (`nvm use` picks it from `.nvmrc`) and pnpm (`npm install --global corepack@0.37.0`, then `corepack enable`, gives the version pinned in `packageManager`).

```sh
git clone https://github.com/jan-ru/my-svelte-app.git
cd my-svelte-app
pnpm install
pnpm run dev
```

The dev server runs at <http://localhost:5173>. Without environment variables the site still runs, uncached and with no login; [docs/configuration.md](docs/configuration.md) lists them.

## Documentation

| Read | For |
| --- | --- |
| [Overview](docs/overview.md) | The design at a glance, design decisions, release history, quality review and roadmap |
| [Pages](docs/pages.md) | What each public page does |
| [Financials and valuation](docs/financials.md) | Using `/financials` and the valuation page, and how they are built |
| [Configuration](docs/configuration.md) | Environment variables, login, caching, security headers, deployment |
| [Development](docs/development.md) | Scripts, project structure, tech stack, conventions and checks; every tracked file belongs to a feature in [`features.toml`](features.toml), which CI checks; each feature's spec is in [`docs/specs/`](docs/specs/) |
| [Workflows](docs/workflows.md) | What runs in CI, what deploys and what is scheduled |
| [Logging](docs/logging.md) | The structured events the server logs, and what they never contain |
| [Observability](docs/observability.md) | The daily production probe (`probe.yml`, `probe.config.json`, [ADR-018](docs/adr/0018-production-probe.md)) and what to do when it alerts |
| [Security policy](SECURITY.md) | How to report a vulnerability, what is supported and what is in place |
| [Releasing](RELEASING.md) and [Changelog](CHANGELOG.md) | How a release is cut, and what each release brought |
| [Decisions](docs/adr/README.md) and [Quality review](docs/quality/README.md) | One ADR per decision; what CI enforces and what to watch |
| [Classification data](docs/crosswalk.md), [Countries and industries (size data)](docs/size.md), [Design tokens](docs/horizon-tokens.md) | How the generated data and the Horizon theme are built |
| [Svelte MCP](docs/svelte-mcp.md) and [AGENTS.md](AGENTS.md) | Setup for coding agents, and the rules for contributors and agents |
| [API reference](https://my-svelte-app-docs.pages.dev/) | TypeDoc reference of `src/lib` |

## License

[MIT](LICENSE) © Jan-Ru Muller
