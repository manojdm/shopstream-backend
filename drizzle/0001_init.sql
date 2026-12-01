CREATE TYPE "public"."product_category" AS ENUM('ELECTRONICS', 'APPAREL', 'HOME');--> statement-breakpoint
CREATE TYPE "public"."product_status" AS ENUM('ACTIVE', 'OUT_OF_STOCK', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."related_source" AS ENUM('VECTOR', 'CATEGORY', 'RULE', 'LLM', 'CO_PURCHASE');--> statement-breakpoint
CREATE TYPE "public"."related_type" AS ENUM('SIMILAR', 'COMPLEMENT');--> statement-breakpoint
CREATE TYPE "public"."order_source" AS ENUM('WEB', 'ASSISTANT');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('PLACED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "products" (
	"id" text PRIMARY KEY NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"short_description" text NOT NULL,
	"description" text NOT NULL,
	"category" "product_category" NOT NULL,
	"price_cents" integer NOT NULL,
	"currency" char(3) DEFAULT 'USD' NOT NULL,
	"stock_level" integer NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"image_url" text,
	"status" "product_status" DEFAULT 'ACTIVE' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search_tsv" "tsvector" GENERATED ALWAYS AS (
      setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
      setweight(to_tsvector('english', immutable_array_to_string(tags, ' ')), 'B') ||
      setweight(to_tsvector('english', coalesce(short_description, '')), 'C') ||
      setweight(to_tsvector('english', coalesce(description, '')), 'D')) STORED,
	CONSTRAINT "products_sku_unique" UNIQUE("sku"),
	CONSTRAINT "products_price_nonneg" CHECK ("products"."price_cents" >= 0),
	CONSTRAINT "products_stock_nonneg" CHECK ("products"."stock_level" >= 0)
);
--> statement-breakpoint
CREATE TABLE "product_embeddings" (
	"product_id" text NOT NULL,
	"model_key" text NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"content_hash" char(64) NOT NULL,
	"embedded_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_embeddings_product_id_model_key_pk" PRIMARY KEY("product_id","model_key")
);
--> statement-breakpoint
CREATE TABLE "complement_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"source_category" "product_category",
	"source_tag" text,
	"target_category" "product_category",
	"target_tag" text NOT NULL,
	"weight" real DEFAULT 1 NOT NULL,
	"reason_template" text NOT NULL,
	CONSTRAINT "complement_rules_source" CHECK ("complement_rules"."source_category" IS NOT NULL OR "complement_rules"."source_tag" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "product_relations" (
	"product_id" text NOT NULL,
	"related_product_id" text NOT NULL,
	"type" "related_type" NOT NULL,
	"source" "related_source" NOT NULL,
	"score" real NOT NULL,
	"reason" text NOT NULL,
	"generator_version" text NOT NULL,
	"source_content_hash" char(64),
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_relations_product_id_related_product_id_type_source_pk" PRIMARY KEY("product_id","related_product_id","type","source"),
	CONSTRAINT "product_relations_not_self" CHECK ("product_relations"."product_id" <> "product_relations"."related_product_id")
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"key" text NOT NULL,
	"scope" text NOT NULL,
	"request_hash" char(64) NOT NULL,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() + interval '24 hours' NOT NULL,
	CONSTRAINT "idempotency_keys_scope_key_pk" PRIMARY KEY("scope","key")
);
--> statement-breakpoint
CREATE TABLE "order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"line_no" smallint NOT NULL,
	"product_id" text NOT NULL,
	"sku_snapshot" text NOT NULL,
	"name_snapshot" text NOT NULL,
	"image_url_snapshot" text,
	"unit_price_cents" integer NOT NULL,
	"quantity" integer NOT NULL,
	"line_total_cents" integer NOT NULL,
	CONSTRAINT "order_lines_order_product" UNIQUE("order_id","product_id"),
	CONSTRAINT "order_lines_order_line_no" UNIQUE("order_id","line_no"),
	CONSTRAINT "order_lines_unit_price_nonneg" CHECK ("order_lines"."unit_price_cents" >= 0),
	CONSTRAINT "order_lines_quantity_positive" CHECK ("order_lines"."quantity" > 0),
	CONSTRAINT "order_lines_total_nonneg" CHECK ("order_lines"."line_total_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_number" text NOT NULL,
	"customer_email" "citext" NOT NULL,
	"status" "order_status" DEFAULT 'PLACED' NOT NULL,
	"currency" char(3) DEFAULT 'USD' NOT NULL,
	"subtotal_cents" integer NOT NULL,
	"item_count" integer NOT NULL,
	"source" "order_source" DEFAULT 'WEB' NOT NULL,
	"placed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_order_number_unique" UNIQUE("order_number"),
	CONSTRAINT "orders_subtotal_nonneg" CHECK ("orders"."subtotal_cents" >= 0),
	CONSTRAINT "orders_item_count_positive" CHECK ("orders"."item_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "search_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"query" text NOT NULL,
	"normalized_query" text NOT NULL,
	"requested_mode" text NOT NULL,
	"served_mode" text NOT NULL,
	"fallback_reason" text,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"interpretation" jsonb,
	"result_ids" text[] NOT NULL,
	"top_similarity" real,
	"latency_ms" integer NOT NULL,
	"session_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assistant_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"customer_email" "citext",
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pending_order" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_embeddings" ADD CONSTRAINT "product_embeddings_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_relations" ADD CONSTRAINT "product_relations_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_relations" ADD CONSTRAINT "product_relations_related_product_id_products_id_fk" FOREIGN KEY ("related_product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_search_tsv_gin" ON "products" USING gin ("search_tsv");--> statement-breakpoint
CREATE INDEX "products_name_trgm" ON "products" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "products_tags_gin" ON "products" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "products_cat_status" ON "products" USING btree ("category","status");--> statement-breakpoint
CREATE INDEX "products_price" ON "products" USING btree ("price_cents");--> statement-breakpoint
CREATE INDEX "product_embeddings_hnsw" ON "product_embeddings" USING hnsw ("embedding" vector_cosine_ops) WITH (m=16,ef_construction=64);--> statement-breakpoint
CREATE INDEX "order_lines_product" ON "order_lines" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "orders_customer_created" ON "orders" USING btree ("customer_email","created_at" DESC NULLS LAST);