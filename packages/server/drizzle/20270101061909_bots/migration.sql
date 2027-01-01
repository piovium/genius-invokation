CREATE TABLE "Bot" (
	"id" serial PRIMARY KEY,
	"ownerId" integer NOT NULL,
	"name" varchar(64) NOT NULL,
	"description" varchar(256) NOT NULL,
	"apiKey" text,
	"createdAt" timestamp(3) DEFAULT now() NOT NULL,
	"revokedAt" timestamp(3)
);
--> statement-breakpoint
CREATE TABLE "BotOnGames" (
	"botId" integer,
	"gameId" integer,
	"who" integer NOT NULL,
	CONSTRAINT "BotOnGames_pkey" PRIMARY KEY("botId","gameId"),
	CONSTRAINT "BotOnGames_who_check" CHECK ("who" in (0, 1))
);
--> statement-breakpoint
ALTER TABLE "Game" ADD COLUMN "winnerBotId" integer;--> statement-breakpoint
ALTER TABLE "Bot" ADD CONSTRAINT "Bot_ownerId_User_id_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "BotOnGames" ADD CONSTRAINT "BotOnGames_botId_Bot_id_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "BotOnGames" ADD CONSTRAINT "BotOnGames_gameId_Game_id_fkey" FOREIGN KEY ("gameId") REFERENCES "Game"("id") ON DELETE RESTRICT ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "Game" ADD CONSTRAINT "Game_winnerBotId_Bot_id_fkey" FOREIGN KEY ("winnerBotId") REFERENCES "Bot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;