// exifr는 exports 필드가 없어 lite 번들 경로에 타입이 붙지 않는다 — 기본 진입점의 타입을 그대로 쓴다
declare module 'exifr/dist/lite.esm.mjs' {
  export * from 'exifr';
  export { default } from 'exifr';
}
