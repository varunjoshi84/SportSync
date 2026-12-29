import { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase2aMatchLocks1700000000003 implements MigrationInterface {
  name = 'Phase2aMatchLocks1700000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "match_locks" (
        "match_id" integer PRIMARY KEY REFERENCES "matches"("id") ON DELETE CASCADE,
        "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "acquired_at" TIMESTAMP NOT NULL DEFAULT now(),
        "heartbeat_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "match_locks"`);
  }
}
