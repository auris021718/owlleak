import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { countTotalUnread } from '@/lib/chat';

/** 메뉴 배지용 전체 안 읽은 메시지 수 */
export async function GET(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.partnerId) {
      return NextResponse.json({ success: true, total: 0 });
    }
    const total = await countTotalUnread(session.partnerId);
    return NextResponse.json({ success: true, total });
  } catch (error) {
    console.error('[chat] unread error:', error);
    return NextResponse.json({ success: true, total: 0 });
  }
}
