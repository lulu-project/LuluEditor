// 발표 모드와 PPTX가 같이 쓰는 ‘한 화면에 맞추기’: 본문 칸을 넘치지 않는 가장 큰 글자 배율(0.3~1)을 이분 탐색으로 찾음
export function fitBody(body) {
  if (!body) return 1;
  const over = () => body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 2;
  body.style.fontSize = '100%';
  if (!over()) return 1;
  let lo = 0.3, hi = 1;
  for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; body.style.fontSize = (mid * 100) + '%'; if (over()) hi = mid; else lo = mid; }
  body.style.fontSize = (lo * 100) + '%';
  return lo;
}
