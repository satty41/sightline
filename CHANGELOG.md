# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

The project is pre-1.0 and under active development. See [ROADMAP.md](ROADMAP.md)
for what is planned and [README.md](README.md#status) for what currently runs.

### Added

- Repository foundation: MIT license, contribution guide, code of conduct,
  vulnerability disclosure policy, issue and pull request templates.
- Architecture documentation set covering the authorization model, data design,
  retrieval pipeline, and deployment topology.
- Security documentation: control inventory and threat model.

### Security

- `.gitignore` covers `supabase/.temp/` and `.env*.local` from the first commit,
  before any application file exists — so a linked-project identifier or a local
  environment file cannot enter history at any point.

---

## Release history

No releases yet. The first tagged release will be `v0.1.0`, cut when the
ingestion pipeline, authorization model, and retrieval interface are all
functional end to end against a seeded database.

[Unreleased]: https://github.com/satty41/sightline/commits/main
