import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';

/** 관리자용 채팅 신고 목록 (최근 50건) — 신고된 방은 관리자가 열람할 수 있다 */
export async function GET(request: Request) {
  try {
    const admin = await requireAdmin(request);
    if (!admin) {
      return NextResponse.json({ success: false, error: '관리자 권한이 필요합니다.' }, { status: 403 });
    }

    const reports = await prisma.chatReport.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        message: {
          select: {
            id: true,
            roomId: true,
            type: true,
            content: true,
            senderPartnerId: true,
            createdAt: true,
          },
        },
        reporter: { select: { id: true, companyName: true } },
      },
    });

    return NextResponse.json({ success: true, reports });
  } catch (error) {
    console.error('[chat] admin reports error:', error);
    return NextResponse.json({ success: false, error: '신고 목록을 불러오지 못했습니다.' }, { status: 500 });
  }
}
