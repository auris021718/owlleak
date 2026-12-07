-- 사용자(계정)별 현장 체크리스트 기본 단가 설정 테이블
-- Supabase SQL Editor에서 1회 실행하세요. 코드 배포 전후 어느 쪽에 실행해도 됩니다.
-- (테이블이 없어도 페이지는 기기 저장 방식으로 폴백 동작합니다.)

CREATE TABLE IF NOT EXISTS "UserPriceSetting" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL UNIQUE REFERENCES "User"("id") ON DELETE CASCADE,
  "costs" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
