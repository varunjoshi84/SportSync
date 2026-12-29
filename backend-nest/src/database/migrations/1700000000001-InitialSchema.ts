import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1700000000001 implements MigrationInterface {
  name = 'InitialSchema1700000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "users_role_enum" AS ENUM('user', 'admin');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "users_account_type_enum" AS ENUM('user', 'admin');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "matches_sport_enum" AS ENUM('cricket', 'football');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "matches_status_enum" AS ENUM('upcoming', 'live', 'completed');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "feedback_status_enum" AS ENUM('pending', 'read', 'responded');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" SERIAL PRIMARY KEY,
        "username" varchar(50) NOT NULL UNIQUE,
        "email" varchar(100) NOT NULL UNIQUE,
        "password" varchar(255) NOT NULL,
        "role" "users_role_enum" NOT NULL DEFAULT 'user',
        "account_type" "users_account_type_enum" NOT NULL DEFAULT 'user',
        "verification_code" varchar(100),
        "is_verified" boolean NOT NULL DEFAULT false,
        "favorite_sport" varchar(50),
        "favorite_team" varchar(50),
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "matches" (
        "id" SERIAL PRIMARY KEY,
        "sport" "matches_sport_enum" NOT NULL,
        "team1" varchar(100) NOT NULL,
        "team2" varchar(100) NOT NULL,
        "team1_score" integer NOT NULL DEFAULT 0,
        "team2_score" integer NOT NULL DEFAULT 0,
        "status" "matches_status_enum" NOT NULL DEFAULT 'upcoming',
        "venue" varchar(200),
        "location" varchar(100),
        "match_time" TIMESTAMP,
        "winner" varchar(100),
        "team1_wickets" integer NOT NULL DEFAULT 0,
        "team2_wickets" integer NOT NULL DEFAULT 0,
        "team1_overs" numeric(5,1) NOT NULL DEFAULT 0.0,
        "team2_overs" numeric(5,1) NOT NULL DEFAULT 0.0,
        "team1_shots" integer NOT NULL DEFAULT 0,
        "team2_shots" integer NOT NULL DEFAULT 0,
        "team1_possession" integer NOT NULL DEFAULT 50,
        "team2_possession" integer NOT NULL DEFAULT 50,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "players" (
        "id" SERIAL PRIMARY KEY,
        "match_id" integer NOT NULL REFERENCES "matches"("id") ON DELETE CASCADE,
        "team" varchar(100) NOT NULL,
        "name" varchar(100) NOT NULL,
        "role" varchar(50) NOT NULL,
        "score" integer NOT NULL DEFAULT 0,
        "sport" varchar(20) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "favorites" (
        "id" SERIAL PRIMARY KEY,
        "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "match_id" integer NOT NULL REFERENCES "matches"("id") ON DELETE CASCADE,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_favorites_user_match" UNIQUE ("user_id", "match_id")
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "news" (
        "id" SERIAL PRIMARY KEY,
        "category" varchar(50) NOT NULL,
        "title" varchar(255) NOT NULL,
        "content" text NOT NULL,
        "image_url" varchar(255),
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "feedback" (
        "id" SERIAL PRIMARY KEY,
        "name" varchar(100) NOT NULL,
        "email" varchar(100) NOT NULL,
        "subject" varchar(200) NOT NULL,
        "message" text NOT NULL,
        "status" "feedback_status_enum" NOT NULL DEFAULT 'pending',
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "subscriptions" (
        "id" SERIAL PRIMARY KEY,
        "email" varchar(100) NOT NULL UNIQUE,
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "subscriptions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "feedback"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "news"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "favorites"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "players"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "matches"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "feedback_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "matches_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "matches_sport_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "users_account_type_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "users_role_enum"`);
  }
}
