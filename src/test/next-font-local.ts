// 시험용: next/font/local은 Next 빌드에서만 바뀌므로 같은 모양의 빈 값을 돌려준다
export default function localFont() {
  return { className: '', variable: '', style: { fontFamily: '' } };
}
