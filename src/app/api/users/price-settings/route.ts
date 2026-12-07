import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import prisma from '@/lib/prisma';

// 현장 체크리스트 기본 단가: 계정(사용자)별 서버 저장
// - 비로그인 상태에서는 costs: null을 돌려주고, 페이지는 기기 저장(localStorage)으로 폴백한다.
// - 테이블이 아직 없어도 조회는 폴백(null)으로 동작한다.

function sanitizeCosts(input: unknown): Record<string, number> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length === 0 || entries.length > 100) return null;
  const result: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (typeof key !== 'string' || key.length === 0 || key.length > 50) return null;
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num) || num < 0 || num > 100_000_000) return null;
    result[key] = Math.round(num);
  }
  return result;
}

export async function GET(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.userId) {
      return NextResponse.json({ success: true, costs: null });
    }
    const row = await prisma.userPriceSetting.findUnique({
      where: { userId: session.userId },
      select: { costs: true },
    });
    return NextResponse.json({ success: true, costs: row?.costs ?? null });
  } catch (error) {
    console.error('[price-settings] GET error:', error);
    return NextResponse.json({ success: true, costs: null });
  }
}

export async function PUT(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.userId) {
      return NextResponse.json(
        { success: false, error: '로그인이 필요합니다.' },
        { status: 401 },
      );
    }
    const body = await request.json().catch(() => null);
    const costs = sanitizeCosts(body?.costs);
    if (!costs) {
      return NextResponse.json(
        { success: false, error: '단가 형식이 올바르지 않습니다.' },
        { status: 400 },
      );
    }
    await prisma.userPriceSetting.upsert({
      where: { userId: session.userId },
      create: { userId: session.userId, costs },
      update: { costs },
    });
    return NextResponse.json({ success: true, costs });
  } catch (error) {
    console.error('[price-settings] PUT error:', error);
    return NextResponse.json(
      { success: false, error: '서버 저장에 실패했습니다.' },
      { status: 500 },
    );
  }
}
