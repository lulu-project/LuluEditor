// 마크다운 해석 규칙 보정(미리보기·내보내기 공통)
// 취소선은 물결표 두 개(~~글자~~)만 인정한다. 마크다운 표준(GFM)은 한 개(~글자~)도 취소선으로 보는데,
// 한국어 글은 ‘3월~5월’, ‘10~20명’처럼 범위를 물결표로 쓰므로 한 문단에 둘만 있어도 그 사이가 줄 그어진다.
export const tildeRule = {
  tokenizer: {
    del(src) {
      const m = /^~~(?=[^\s~])([\s\S]*?[^\s~])~~(?!~)/.exec(src);
      if (m) return { type: 'del', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) };
      return undefined;   // false가 아니라 undefined: 원래 규칙(한 개도 취소선)으로 넘기지 않고 글자로 둠
    }
  }
};
