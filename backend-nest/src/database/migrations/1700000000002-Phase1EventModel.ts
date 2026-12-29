import { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase1EventModel1700000000002 implements MigrationInterface {
  name = 'Phase1EventModel1700000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "match_officials_role_enum" AS ENUM(
          'umpire', 'third_umpire', 'referee', 'assistant_referee', 'fourth_official', 'var'
        );
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "team_side_enum" AS ENUM('team1', 'team2');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "match_toss_decision_enum" AS ENUM('bat', 'bowl', 'kickoff', 'side');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE "tournaments" (
        "id" SERIAL PRIMARY KEY,
        "name" varchar(150) NOT NULL,
        "short_name" varchar(30),
        "sport" "matches_sport_enum" NOT NULL,
        "format" varchar(30),
        "season" varchar(30),
        "start_date" date,
        "end_date" date,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE "venues" (
        "id" SERIAL PRIMARY KEY,
        "name" varchar(200) NOT NULL,
        "city" varchar(100),
        "country" varchar(100),
        "capacity" integer,
        "timezone" varchar(60),
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      ALTER TABLE "matches"
        ADD COLUMN IF NOT EXISTS "tournament_id" integer REFERENCES "tournaments"("id") ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS "venue_id" integer REFERENCES "venues"("id") ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS "format" varchar(30),
        ADD COLUMN IF NOT EXISTS "overs_limit" integer;
    `);

    await queryRunner.query(`
      CREATE TABLE "match_officials" (
        "id" SERIAL PRIMARY KEY,
        "match_id" integer NOT NULL REFERENCES "matches"("id") ON DELETE CASCADE,
        "name" varchar(100) NOT NULL,
        "role" "match_officials_role_enum" NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE "match_squads" (
        "id" SERIAL PRIMARY KEY,
        "match_id" integer NOT NULL REFERENCES "matches"("id") ON DELETE CASCADE,
        "player_id" integer NOT NULL REFERENCES "players"("id") ON DELETE CASCADE,
        "team_side" "team_side_enum" NOT NULL,
        "is_playing_xi" boolean NOT NULL DEFAULT false,
        "batting_order" integer,
        "is_captain" boolean NOT NULL DEFAULT false,
        "is_wicketkeeper" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_match_squads_match_player" UNIQUE ("match_id", "player_id")
      );
    `);

    await queryRunner.query(`
      CREATE TABLE "match_toss" (
        "id" SERIAL PRIMARY KEY,
        "match_id" integer NOT NULL UNIQUE REFERENCES "matches"("id") ON DELETE CASCADE,
        "won_by_side" "team_side_enum" NOT NULL,
        "decision" "match_toss_decision_enum" NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE "innings" (
        "id" SERIAL PRIMARY KEY,
        "match_id" integer NOT NULL REFERENCES "matches"("id") ON DELETE CASCADE,
        "innings_number" integer NOT NULL,
        "batting_side" "team_side_enum" NOT NULL,
        "bowling_side" "team_side_enum" NOT NULL,
        "target" integer,
        "overs_limit" integer,
        "is_completed" boolean NOT NULL DEFAULT false,
        "declared" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_innings_match_number" UNIQUE ("match_id", "innings_number")
      );
    `);

    await queryRunner.query(`
      CREATE TABLE "match_events" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "match_id" integer NOT NULL REFERENCES "matches"("id") ON DELETE CASCADE,
        "period" integer NOT NULL DEFAULT 1,
        "seq" integer NOT NULL,
        "client_event_id" uuid,
        "type" varchar(40) NOT NULL,
        "payload" jsonb NOT NULL,
        "created_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "voided_at" TIMESTAMP,
        "voided_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
        "void_reason" text
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "IDX_match_events_match_seq"
        ON "match_events" ("match_id", "seq");
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "IDX_match_events_client_idempotency"
        ON "match_events" ("match_id", "client_event_id")
        WHERE "client_event_id" IS NOT NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_match_events_match_voided"
        ON "match_events" ("match_id", "voided_at");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_match_events_match_voided"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_match_events_client_idempotency"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_match_events_match_seq"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "match_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "innings"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "match_toss"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "match_squads"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "match_officials"`);
    await queryRunner.query(`
      ALTER TABLE "matches"
        DROP COLUMN IF EXISTS "overs_limit",
        DROP COLUMN IF EXISTS "format",
        DROP COLUMN IF EXISTS "venue_id",
        DROP COLUMN IF EXISTS "tournament_id";
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "venues"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tournaments"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "match_toss_decision_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "team_side_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "match_officials_role_enum"`);
  }
}
