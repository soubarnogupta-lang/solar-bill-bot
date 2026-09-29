/* Shared mutable app state — a plain object so every module that
   requires it sees the same live values (mirrors the free
   variables CUR/LANG/VIEW from the original single script). */
const state = { CUR:null, LANG:'en', VIEW:'cust' };

module.exports = { state };
