# Recommended solution

## Primary solution

Proceed with a **curated, creator-authorized library plus local batch import**. Keep source discovery manual/approved until MakerWorld provides written access authorization. Require evidence for storage, business physical use, imagery, and modifications separately. Use the local adapter PoC for metadata normalization, duplicate handling, file type/header checks, SHA-256, and a rights review queue. Keep production listing gated by existing QD18 validation, admin review, and explicit rights approval.

This is executable today for files creators directly supply or files whose rights Taiyue can document. It does not solve the current 491 entries automatically: their rights and files are unknown.

## Fallback

Seek an official MakerWorld business/API agreement. If granted, implement a versioned official adapter and restrict access to approved routes and request limits. Do not use undocumented Bambu Handy internals as a fallback. A third-party API can be a metadata-only candidate after contract review and a test credential is explicitly authorized; it cannot grant physical-use rights.

## Manual import

Administrator supplies CSV/JSON and a local asset package with per-file authorization references. The tool checks container safety/hash and produces a review manifest. A reviewer records rights, then a separate offline processing step validates geometry and P2S slicing. No automatic shop listing.

## Blocking conditions

1. MakerWorld current terms/API permission could not be verified because terms pages returned 403 and `/policies` is disallowed by CN robots.
2. No authorized test credentials for third-party APIs.
3. No actual licensed model files or permission letters were supplied.
4. No representative real file sample is available to benchmark 3MF decomposition, time/material, or QD18 compatibility.

Therefore: a sustainable, scalable pipeline is **technically feasible for rights-cleared local/creator-supplied assets**, but a legally authorized automated MakerWorld supply channel is **not established**. At present, there is no evidence-backed basis to automatically acquire or process the 491 indexed MakerWorld models.
