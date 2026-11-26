import type { FrameSlots } from '@/lib/slots';

export const FRAME_FONT = '"Pretendard Variable", sans-serif';

// Dynamic subsets must be requested with the actual text, including Korean glyphs.
export async function loadFrameFonts(slots: FrameSlots): Promise<void> {
  const upper = `${slots.topLeft} ${slots.topRight}` || ' ';
  const lower = `${slots.bottomLeft} ${slots.bottomRight}` || ' ';
  // 공백을 항상 붙여, Pretendard에 없는 글자(이모지 등)만 있어도 로드 결과가 비지 않게 한다
  const logo = [slots.logo, slots.logo2].map((slot) => slot?.kind === 'text' ? `${slot.text} ` : '').join('') || ' ';
  const faces = await Promise.all([
    document.fonts.load(`600 100px ${FRAME_FONT}`, upper),
    document.fonts.load(`400 100px ${FRAME_FONT}`, lower),
    document.fonts.load(`700 100px ${FRAME_FONT}`, logo),
  ]);
  if (faces.some((result) => result.length === 0)) throw new Error('글꼴을 불러오지 못했습니다.');
}
