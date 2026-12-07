# Onboarding Exercise — Member Web App

A small members-only web app, built in one week. This README is the assignment and the criteria it is judged on.

## Schedule

| Day | Date | What happens |
| --- | --- | --- |
| Day 1 | Fri 2026-10-09 | Briefing; start with the design memo |
| Day 3 | Tue 2026-10-13 | Mid-week check: progress against your design memo, with feedback |
| Last day | Thu 2026-10-15 or Fri 2026-10-16 (to be confirmed) | Final presentation |

## How to work in this repo

- **Design memo first.** Commit it under `docs/` before any code. The commit timestamps are the evidence.
- **One PR per feature** (login, roles, member list, edit). Work on a branch per feature and merge it into `main` through a PR; don't push to `main` directly. Fill in the PR template: what changed, why, and how it was verified.
- **Commit every day.** PRs are merged with merge commits, so your daily commits stay visible on `main`.
- **Tests point back to the use cases.** Including the cases that must be refused.

---

# Evaluation Criteria — Member Web App Exercise

Oct 8, 2026 · Genki Sugino

## Purpose

We judge this exercise on how the app was designed, built and tested, not on whether it got finished. With AI, an app this size takes a few hours, so finishing tells us almost nothing.

- **AI-assisted coding (vibe coding) is allowed.** We are not testing typing speed or how well someone knows a language by heart.
- **What we test** is whether the person understands what they shipped. Did they get the intent of the architecture, and can they show that the result works as specified?
- **Why this matters:** today a good engineer is mostly someone who can tell a good AI output from a bad one. That takes the same mental model of the code that writing it builds.

## The assignment

Joren builds a small members-only web app in one week, on an environment Daniel prepares in advance.

| Area | Scope |
| --- | --- |
| Login | Users sign in and sign out |
| Roles | Two roles: Member and Admin |
| Admin | Sees the member list and can edit member details |
| Language and stack | Any. The choice is part of the design and should be explained |
| Time | 1 week |

## Deliverables and traceability

Every step has to leave a record, so we can see how the work was done and not just the final result.

1. **Design memo, before any code** (1–2 pages): use cases, data model (users and roles), layer structure, and where authorization is checked. Commit timestamps must show it came first.
2. **One PR per feature** (login, roles, member list, edit). Each PR description states *what* changed, *why*, and *how it was verified*.
3. **Commits every day.** One large commit at the end suggests the code was generated without being understood.
4. **Mid-week check on day 3**: a short review of progress against the design memo, with feedback given to Joren.
5. **Test viewpoints and automated tests**, mapped back to the use cases and the design.
6. **Final presentation** of his own code: a demo, a walk through the diff, and Q&A. Research-style slides do not count.

## Passing criteria

The bar for each item is that the work goes in the right direction, not that it is complete. The right column describes what "right direction" looks like.

Judgment: **Aligned** / **Partly aligned** / **Off track**

| Area | Criterion | What "right direction" looks like |
| --- | --- | --- |
| Design | D1. Thought through the use cases | The main use cases are written as *who does what*, e.g. a member signs in, an admin views the list, an admin edits a member. Rough is fine |
| Design | D2. Designed the layers (any language) | Presentation, application logic and data are separated in some deliberate way. The memo says which layer enforces authorization |
| Implementation | I1. Built it as designed | The code structure matches the layers in the memo. Where it differs, there is a stated reason |
| Implementation | I2. Added robustness on purpose | At least one deliberate safeguard, e.g. input validation, hashed passwords, or a server-side role check (not only hiding buttons in the UI) |
| Implementation | I3. Can explain the above | Explains, in his own words, why the code is shaped this way and what each safeguard protects against |
| Testing | T1. Tests prove the design spec | Tests check what the design decided, especially the role boundary |
| Testing | T2. Scenarios come from the use cases | End-to-end scenarios follow the use cases, including the ones that must be refused (a member opening an admin page, a user who is not logged in) |

## How to judge

Each item gets one of three marks: Aligned, Partly aligned or Off track. There are no point scores.

1. **I3 ("can explain") is a gate.** If Joren cannot explain a piece of work, we do not count it toward the other items, however good it looks. Allowing AI only works if we hold this line.
2. **The chain must hold.** Use cases lead to the layer design, the design leads to the implementation, and the tests point back to both. In the final session, ask him to show which test covers which use case. If he can connect them, the work is traceable.
3. **Record facts, not impressions.** Write down what was submitted and when, what he answered, and where he got stuck. Leave out labels like "seemed unmotivated".

```mermaid
flowchart LR
    UC["Use cases<br/>D1"] --> LD["Layer design<br/>D2"] --> IM["Implementation<br/>I1 · I2 · I3 is the gate"]
    T["Tests"] -- "T2 scenarios" --> UC
    T -- "T1 proves the spec" --> LD
    T -- "verifies" --> IM
```

If any arrow cannot be traced in his own work, the chain is broken and the related items are Partly aligned at best.

## Final presentation

In the final session we ask questions that only someone who understands the code can answer. Prepare them before the session.

| Question | Criteria it tests |
| --- | --- |
| What happens if a Member calls the admin URL or API directly? | D2, I2, T2 |
| Where are passwords stored, and in what form? | I2, I3 |
| How is the login session kept, and when does it expire? | I3 |
| What happens if an Admin demotes themselves to Member? | D1, T2 |
| Which use case does this test cover? Show the link. | T1, T2 |
| Which part of this code is most likely to break, and why? | I3, T1 |
| Make this small change now, without AI. | I3 |

## Roles

| Who | Role |
| --- | --- |
| Daniel | Prepares the environment, briefs Joren on the assignment and these criteria, runs the day-3 check, and records the facts |
| Markrey | Joins the final presentation as a second reviewer, so the judgment does not rest on one person |
| Sugino | Makes the overall decision based on the record |

Joren should see this page before he starts. Knowing the bar in advance is fair to him and makes the result easier to explain.

---

## Project setup

How to install, configure, run and test the app: [docs/project-setup.md](docs/project-setup.md).
