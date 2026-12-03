// Types de la base Supabase (schéma public), générés depuis le projet
// Notym_site (tables billing_* écrites à la main au même format, d'après la
// migration 20261202100000_billing.sql). À régénérer après chaque migration :
// `npx supabase gen types typescript --project-id jzrpfbdkarjcawndrltt`.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  // Permet à createClient de choisir les bonnes options pour cette version de PostgREST.
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      admins: {
        Row: {
          created_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      articles: {
        Row: {
          content: string;
          cover_alt: string;
          cover_url: string | null;
          created_at: string;
          excerpt: string;
          id: string;
          published: boolean;
          published_at: string | null;
          slug: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          content?: string;
          cover_alt?: string;
          cover_url?: string | null;
          created_at?: string;
          excerpt?: string;
          id?: string;
          published?: boolean;
          published_at?: string | null;
          slug: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          content?: string;
          cover_alt?: string;
          cover_url?: string | null;
          created_at?: string;
          excerpt?: string;
          id?: string;
          published?: boolean;
          published_at?: string | null;
          slug?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      brands: {
        Row: {
          created_at: string;
          id: string;
          logo_url: string | null;
          name: string;
          slug: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          logo_url?: string | null;
          name: string;
          slug: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          logo_url?: string | null;
          name?: string;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          name: string;
          parent_id: string | null;
          slug: string;
          sort: number;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          description?: string;
          id?: string;
          name: string;
          parent_id?: string | null;
          slug: string;
          sort?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          name?: string;
          parent_id?: string | null;
          slug?: string;
          sort?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      products: {
        Row: {
          brand_id: string | null;
          category_id: string;
          created_at: string;
          description: string | null;
          featured: boolean;
          id: string;
          images: string[];
          in_stock: boolean | null;
          is_best_seller: boolean;
          is_new: boolean;
          is_promo: boolean;
          legacy_id: number | null;
          name: string;
          pack_label: string;
          popularity: number;
          price_from_ht_cents: number | null;
          published: boolean;
          sku: string | null;
          slug: string;
          units_per_pack: number | null;
          updated_at: string;
          volume: string | null;
        };
        Insert: {
          brand_id?: string | null;
          category_id: string;
          created_at?: string;
          description?: string | null;
          featured?: boolean;
          id?: string;
          images?: string[];
          in_stock?: boolean | null;
          is_best_seller?: boolean;
          is_new?: boolean;
          is_promo?: boolean;
          legacy_id?: number | null;
          name: string;
          pack_label: string;
          popularity?: number;
          price_from_ht_cents?: number | null;
          published?: boolean;
          sku?: string | null;
          slug: string;
          units_per_pack?: number | null;
          updated_at?: string;
          volume?: string | null;
        };
        Update: {
          brand_id?: string | null;
          category_id?: string;
          created_at?: string;
          description?: string | null;
          featured?: boolean;
          id?: string;
          images?: string[];
          in_stock?: boolean | null;
          is_best_seller?: boolean;
          is_new?: boolean;
          is_promo?: boolean;
          legacy_id?: number | null;
          name?: string;
          pack_label?: string;
          popularity?: number;
          price_from_ht_cents?: number | null;
          published?: boolean;
          sku?: string | null;
          slug?: string;
          units_per_pack?: number | null;
          updated_at?: string;
          volume?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "products_brand_id_fkey";
            columns: ["brand_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "products_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      requests: {
        Row: {
          company_name: string;
          contact_name: string;
          created_at: string;
          details: Json;
          email: string;
          id: string;
          lines: Json;
          notes: string;
          phone: string;
          received_at: string;
          reference: string;
          status: string;
          type: string;
          updated_at: string;
        };
        Insert: {
          company_name: string;
          contact_name: string;
          created_at?: string;
          details: Json;
          email: string;
          id?: string;
          lines?: Json;
          notes?: string;
          phone: string;
          received_at?: string;
          reference: string;
          status?: string;
          type: string;
          updated_at?: string;
        };
        Update: {
          company_name?: string;
          contact_name?: string;
          created_at?: string;
          details?: Json;
          email?: string;
          id?: string;
          lines?: Json;
          notes?: string;
          phone?: string;
          received_at?: string;
          reference?: string;
          status?: string;
          type?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      billing_counters: {
        Row: {
          kind: string;
          last_number: number;
          year: number;
        };
        Insert: {
          kind: string;
          last_number?: number;
          year: number;
        };
        Update: {
          kind?: string;
          last_number?: number;
          year?: number;
        };
        Relationships: [];
      };
      billing_customers: {
        Row: {
          address_line: string;
          archived: boolean;
          city: string;
          contact_name: string;
          country: string;
          created_at: string;
          email: string;
          id: string;
          kind: string;
          name: string;
          notes: string;
          phone: string;
          postal_code: string;
          siren: string;
          updated_at: string;
          vat_number: string;
        };
        Insert: {
          address_line?: string;
          archived?: boolean;
          city?: string;
          contact_name?: string;
          country?: string;
          created_at?: string;
          email?: string;
          id?: string;
          kind?: string;
          name: string;
          notes?: string;
          phone?: string;
          postal_code?: string;
          siren?: string;
          updated_at?: string;
          vat_number?: string;
        };
        Update: {
          address_line?: string;
          archived?: boolean;
          city?: string;
          contact_name?: string;
          country?: string;
          created_at?: string;
          email?: string;
          id?: string;
          kind?: string;
          name?: string;
          notes?: string;
          phone?: string;
          postal_code?: string;
          siren?: string;
          updated_at?: string;
          vat_number?: string;
        };
        Relationships: [];
      };
      billing_document_lines: {
        Row: {
          designation: string;
          discount_bp: number;
          document_id: string;
          id: string;
          line_cost_cents: number | null;
          line_net_cents: number;
          line_restock_cost_cents: number | null;
          position: number;
          product_id: string | null;
          quantity_milli: number;
          reference: string;
          restock_quantity_milli: number;
          source_line_id: string | null;
          unit: string;
          unit_cost_cents: number | null;
          unit_price_cents: number;
          vat_rate_bp: number;
        };
        Insert: {
          designation: string;
          discount_bp?: number;
          document_id: string;
          id?: string;
          line_cost_cents?: never;
          line_net_cents?: never;
          line_restock_cost_cents?: never;
          position: number;
          product_id?: string | null;
          quantity_milli: number;
          reference?: string;
          restock_quantity_milli?: number;
          source_line_id?: string | null;
          unit?: string;
          unit_cost_cents?: number | null;
          unit_price_cents: number;
          vat_rate_bp: number;
        };
        Update: {
          designation?: string;
          discount_bp?: number;
          document_id?: string;
          id?: string;
          line_cost_cents?: never;
          line_net_cents?: never;
          line_restock_cost_cents?: never;
          position?: number;
          product_id?: string | null;
          quantity_milli?: number;
          reference?: string;
          restock_quantity_milli?: number;
          source_line_id?: string | null;
          unit?: string;
          unit_cost_cents?: number | null;
          unit_price_cents?: number;
          vat_rate_bp?: number;
        };
        Relationships: [
          {
            foreignKeyName: "billing_document_lines_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "billing_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_document_lines_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "billing_products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_document_lines_source_line_id_fkey";
            columns: ["source_line_id"];
            isOneToOne: false;
            referencedRelation: "billing_document_lines";
            referencedColumns: ["id"];
          },
        ];
      };
      billing_documents: {
        Row: {
          company_snapshot: Json | null;
          cost_complete: boolean;
          created_at: string;
          customer_id: string | null;
          customer_snapshot: Json | null;
          due_date: string | null;
          id: string;
          issue_date: string;
          issued_at: string | null;
          kind: string;
          notes: string;
          number: string | null;
          payment_terms_text: string;
          sale_date: string | null;
          source_document_id: string | null;
          status: string;
          total_cost_cents: number;
          total_ht_cents: number;
          total_restock_cost_cents: number;
          total_ttc_cents: number;
          total_vat_cents: number;
          updated_at: string;
          vat_breakdown: Json;
        };
        Insert: {
          company_snapshot?: Json | null;
          cost_complete?: boolean;
          created_at?: string;
          customer_id?: string | null;
          customer_snapshot?: Json | null;
          due_date?: string | null;
          id: string;
          issue_date?: string;
          issued_at?: string | null;
          kind: string;
          notes?: string;
          number?: string | null;
          payment_terms_text?: string;
          sale_date?: string | null;
          source_document_id?: string | null;
          status?: string;
          total_cost_cents?: number;
          total_ht_cents?: number;
          total_restock_cost_cents?: number;
          total_ttc_cents?: number;
          total_vat_cents?: number;
          updated_at?: string;
          vat_breakdown?: Json;
        };
        Update: {
          company_snapshot?: Json | null;
          cost_complete?: boolean;
          created_at?: string;
          customer_id?: string | null;
          customer_snapshot?: Json | null;
          due_date?: string | null;
          id?: string;
          issue_date?: string;
          issued_at?: string | null;
          kind?: string;
          notes?: string;
          number?: string | null;
          payment_terms_text?: string;
          sale_date?: string | null;
          source_document_id?: string | null;
          status?: string;
          total_cost_cents?: number;
          total_ht_cents?: number;
          total_restock_cost_cents?: number;
          total_ttc_cents?: number;
          total_vat_cents?: number;
          updated_at?: string;
          vat_breakdown?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "billing_documents_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "billing_customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_documents_source_document_id_fkey";
            columns: ["source_document_id"];
            isOneToOne: false;
            referencedRelation: "billing_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      billing_expenses: {
        Row: {
          amount_cents: number;
          category: string;
          created_at: string;
          id: string;
          label: string;
          receipt_path: string | null;
          spent_on: string;
          updated_at: string;
          vat_cents: number;
        };
        Insert: {
          amount_cents: number;
          category: string;
          created_at?: string;
          id: string;
          label?: string;
          receipt_path?: string | null;
          spent_on: string;
          updated_at?: string;
          vat_cents?: number;
        };
        Update: {
          amount_cents?: number;
          category?: string;
          created_at?: string;
          id?: string;
          label?: string;
          receipt_path?: string | null;
          spent_on?: string;
          updated_at?: string;
          vat_cents?: number;
        };
        Relationships: [];
      };
      billing_payments: {
        Row: {
          amount_cents: number;
          created_at: string;
          id: string;
          invoice_id: string;
          kind: string;
          method: string;
          note: string;
          paid_on: string;
        };
        Insert: {
          amount_cents: number;
          created_at?: string;
          id: string;
          invoice_id: string;
          kind?: string;
          method: string;
          note?: string;
          paid_on: string;
        };
        Update: {
          amount_cents?: number;
          created_at?: string;
          id?: string;
          invoice_id?: string;
          kind?: string;
          method?: string;
          note?: string;
          paid_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: "billing_payments_invoice_id_fkey";
            columns: ["invoice_id"];
            isOneToOne: false;
            referencedRelation: "billing_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      billing_products: {
        Row: {
          archived: boolean;
          created_at: string;
          id: string;
          name: string;
          purchase_price_cents: number | null;
          reference: string;
          sale_price_cents: number;
          stock_tracked: boolean;
          unit: string;
          updated_at: string;
          vat_rate_bp: number;
        };
        Insert: {
          archived?: boolean;
          created_at?: string;
          id?: string;
          name: string;
          purchase_price_cents?: number | null;
          reference?: string;
          sale_price_cents: number;
          stock_tracked?: boolean;
          unit?: string;
          updated_at?: string;
          vat_rate_bp: number;
        };
        Update: {
          archived?: boolean;
          created_at?: string;
          id?: string;
          name?: string;
          purchase_price_cents?: number | null;
          reference?: string;
          sale_price_cents?: number;
          stock_tracked?: boolean;
          unit?: string;
          updated_at?: string;
          vat_rate_bp?: number;
        };
        Relationships: [];
      };
      billing_settings: {
        Row: {
          address_line: string;
          bic: string;
          city: string;
          country: string;
          default_vat_rate_bp: number;
          early_payment_text: string;
          email: string;
          iban: string;
          id: number;
          invoice_footer: string;
          late_penalty_text: string;
          legal_form: string;
          legal_name: string;
          operation_category: string;
          payment_terms_days: number;
          payment_terms_text: string;
          phone: string;
          postal_code: string;
          quote_validity_days: number;
          rcs: string;
          recovery_fee_text: string;
          share_capital: string;
          siren: string;
          siret: string;
          trade_name: string;
          updated_at: string;
          vat_number: string;
          vat_on_debits: boolean;
          vat_regime: string;
        };
        Insert: {
          address_line?: string;
          bic?: string;
          city?: string;
          country?: string;
          default_vat_rate_bp?: number;
          early_payment_text?: string;
          email?: string;
          iban?: string;
          id?: number;
          invoice_footer?: string;
          late_penalty_text?: string;
          legal_form?: string;
          legal_name?: string;
          operation_category?: string;
          payment_terms_days?: number;
          payment_terms_text?: string;
          phone?: string;
          postal_code?: string;
          quote_validity_days?: number;
          rcs?: string;
          recovery_fee_text?: string;
          share_capital?: string;
          siren?: string;
          siret?: string;
          trade_name?: string;
          updated_at?: string;
          vat_number?: string;
          vat_on_debits?: boolean;
          vat_regime?: string;
        };
        Update: {
          address_line?: string;
          bic?: string;
          city?: string;
          country?: string;
          default_vat_rate_bp?: number;
          early_payment_text?: string;
          email?: string;
          iban?: string;
          id?: number;
          invoice_footer?: string;
          late_penalty_text?: string;
          legal_form?: string;
          legal_name?: string;
          operation_category?: string;
          payment_terms_days?: number;
          payment_terms_text?: string;
          phone?: string;
          postal_code?: string;
          quote_validity_days?: number;
          rcs?: string;
          recovery_fee_text?: string;
          share_capital?: string;
          siren?: string;
          siret?: string;
          trade_name?: string;
          updated_at?: string;
          vat_number?: string;
          vat_on_debits?: boolean;
          vat_regime?: string;
        };
        Relationships: [];
      };
      billing_stock_movements: {
        Row: {
          created_at: string;
          document_line_id: string | null;
          id: string;
          kind: string;
          moved_on: string;
          note: string;
          product_id: string;
          quantity_milli: number;
          unit_cost_cents: number | null;
        };
        Insert: {
          created_at?: string;
          document_line_id?: string | null;
          id?: string;
          kind: string;
          moved_on: string;
          note?: string;
          product_id: string;
          quantity_milli: number;
          unit_cost_cents?: number | null;
        };
        Update: {
          created_at?: string;
          document_line_id?: string | null;
          id?: string;
          kind?: string;
          moved_on?: string;
          note?: string;
          product_id?: string;
          quantity_milli?: number;
          unit_cost_cents?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "billing_stock_movements_document_line_id_fkey";
            columns: ["document_line_id"];
            isOneToOne: false;
            referencedRelation: "billing_document_lines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_stock_movements_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "billing_products";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      billing_invoice_balances: {
        Row: {
          balance_cents: number;
          credited_cents: number;
          invoice_id: string;
          paid_cents: number;
          total_ttc_cents: number;
        };
        Relationships: [];
      };
      billing_product_stock: {
        Row: {
          product_id: string;
          stock_milli: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      billing_complete_line_cost: {
        Args: { p_line_id: string; p_unit_cost_cents: number };
        Returns: undefined;
      };
      billing_issue_document: {
        Args: { p_document_id: string };
        Returns: { issued_number: string; was_already_issued: boolean }[];
      };
      billing_save_draft: {
        Args: { p_document: Json; p_lines: Json };
        Returns: undefined;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database["public"];

export type Tables<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"];
export type Views<T extends keyof PublicSchema["Views"]> =
  PublicSchema["Views"][T]["Row"];
