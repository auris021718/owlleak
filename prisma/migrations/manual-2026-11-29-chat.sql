-- owlleak 파트너 채팅 테이블 (2026-11-29)
-- Supabase SQL Editor에서 한 번 실행하세요. 모두 IF NOT EXISTS라 여러 번 실행해도 안전합니다.
-- 주의: 이 SQL을 실행하기 전에는 채팅 API가 동작하지 않습니다 (다른 기능에는 영향 없음).

CREATE TABLE IF NOT EXISTS "ChatRoom" (
  "id" SERIAL PRIMARY KEY,
  "type" TEXT NOT NULL DEFAULT 'dm',
  "taskId" INTEGER UNIQUE,
  "title" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatRoom_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "ChatParticipant" (
  "id" SERIAL PRIMARY KEY,
  "roomId" INTEGER NOT NULL,
  "partnerId" INTEGER NOT NULL,
  "lastReadAt" TIMESTAMP(3),
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatParticipant_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE,
  CONSTRAINT "ChatParticipant_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ChatParticipant_roomId_partnerId_key" ON "ChatParticipant"("roomId", "partnerId");
CREATE INDEX IF NOT EXISTS "ChatParticipant_partnerId_idx" ON "ChatParticipant"("partnerId");

CREATE TABLE IF NOT EXISTS "ChatMessage" (
  "id" SERIAL PRIMARY KEY,
  "roomId" INTEGER NOT NULL,
  "senderPartnerId" INTEGER,
  "senderRole" TEXT NOT NULL DEFAULT 'partner',
  "type" TEXT NOT NULL DEFAULT 'text',
  "content" TEXT,
  "imageUrl" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatMessage_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE,
  CONSTRAINT "ChatMessage_senderPartnerId_fkey" FOREIGN KEY ("senderPartnerId") REFERENCES "Partner"("id") ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "ChatMessage_roomId_createdAt_idx" ON "ChatMessage"("roomId", "createdAt");

CREATE TABLE IF NOT EXISTS "ChatReport" (
  "id" SERIAL PRIMARY KEY,
  "messageId" INTEGER NOT NULL,
  "reporterPartnerId" INTEGER NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatReport_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE,
  CONSTRAINT "ChatReport_reporterPartnerId_fkey" FOREIGN KEY ("reporterPartnerId") REFERENCES "Partner"("id") ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS "ChatReport_messageId_idx" ON "ChatReport"("messageId");

CREATE TABLE IF NOT EXISTS "ChatBlock" (
  "id" SERIAL PRIMARY KEY,
  "blockerPartnerId" INTEGER NOT NULL,
  "blockedPartnerId" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatBlock_blockerPartnerId_fkey" FOREIGN KEY ("blockerPartnerId") REFERENCES "Partner"("id") ON DELETE CASCADE,
  CONSTRAINT "ChatBlock_blockedPartnerId_fkey" FOREIGN KEY ("blockedPartnerId") REFERENCES "Partner"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ChatBlock_blockerPartnerId_blockedPartnerId_key" ON "ChatBlock"("blockerPartnerId", "blockedPartnerId");
