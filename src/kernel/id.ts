// ledger/schema.cue の #IDBody と同じ文字の並び。ずれると fixtures/id-body.test.ts が落ちる。
export const ID_BODY = "[0-9a-hjkmnp-tv-z]{4}";

/** 受け入れテストと実装待ちの印を付けられる ID（REQ と SPEC）。 */
export const TESTED_ID = "(?:REQ|SPEC)-" + ID_BODY;
