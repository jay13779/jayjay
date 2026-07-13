import { pgTable, serial, timestamp, varchar, integer, text, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createSchemaFactory } from "drizzle-zod";

export const healthCheck = pgTable("health_check", {
  id: serial().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow(),
});

// 用户表
export const users = pgTable(
  "users",
  {
    id: serial().primaryKey(),
    username: varchar("username", { length: 50 }).notNull().unique(),
    password: varchar("password", { length: 100 }).notNull(),
    role: varchar("role", { length: 20 }).notNull().default("user"), // admin | user
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("users_username_idx").on(table.username),
    index("users_role_idx").on(table.role),
  ]
);

// 货单表
export const shipmentOrders = pgTable(
  "shipment_orders",
  {
    id: serial().primaryKey(),
    name: varchar("name", { length: 100 }).notNull(),
    created_by: integer("created_by").notNull().references(() => users.id),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("shipment_orders_name_idx").on(table.name),
    index("shipment_orders_created_by_idx").on(table.created_by),
  ]
);

// 条码表（导入的条码数据）
export const barcodes = pgTable(
  "barcodes",
  {
    id: serial().primaryKey(),
    order_id: integer("order_id").notNull().references(() => shipmentOrders.id, { onDelete: "cascade" }),
    barcode: varchar("barcode", { length: 200 }).notNull(),
    quantity: integer("quantity").notNull().default(1),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("barcodes_order_id_idx").on(table.order_id),
    index("barcodes_barcode_idx").on(table.barcode),
  ]
);

// 扫码记录表
export const scanRecords = pgTable(
  "scan_records",
  {
    id: serial().primaryKey(),
    order_id: integer("order_id").notNull().references(() => shipmentOrders.id, { onDelete: "cascade" }),
    order_name: varchar("order_name", { length: 100 }).notNull(),
    box_number: varchar("box_number", { length: 50 }).notNull(),
    barcode: varchar("barcode", { length: 200 }).notNull(),
    scanned_by: integer("scanned_by").notNull().references(() => users.id),
    scanned_at: timestamp("scanned_at", { withTimezone: true }).defaultNow().notNull(),
    synced: varchar("synced", { length: 10 }).notNull().default("true"), // true | false
  },
  (table) => [
    index("scan_records_order_id_idx").on(table.order_id),
    index("scan_records_order_name_idx").on(table.order_name),
    index("scan_records_box_number_idx").on(table.box_number),
    index("scan_records_scanned_by_idx").on(table.scanned_by),
    index("scan_records_synced_idx").on(table.synced),
  ]
);

// 操作日志表
export const operationLogs = pgTable(
  "operation_logs",
  {
    id: serial().primaryKey(),
    user_id: integer("user_id").notNull().references(() => users.id),
    action: varchar("action", { length: 50 }).notNull(),
    detail: text("detail"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("operation_logs_user_id_idx").on(table.user_id),
    index("operation_logs_created_at_idx").on(table.created_at),
  ]
);

const { createInsertSchema } = createSchemaFactory({ coerce: { date: true } });
export const insertUserSchema = createInsertSchema(users).pick({ username: true, password: true, role: true });
export const insertShipmentOrderSchema = createInsertSchema(shipmentOrders).pick({ name: true, created_by: true });
export const insertBarcodeSchema = createInsertSchema(barcodes).pick({ order_id: true, barcode: true, quantity: true });
export const insertScanRecordSchema = createInsertSchema(scanRecords).pick({ order_id: true, order_name: true, box_number: true, barcode: true, scanned_by: true });

export type User = typeof users.$inferSelect;
export type ShipmentOrder = typeof shipmentOrders.$inferSelect;
export type Barcode = typeof barcodes.$inferSelect;
export type ScanRecord = typeof scanRecords.$inferSelect;
export type OperationLog = typeof operationLogs.$inferSelect;
