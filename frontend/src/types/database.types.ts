export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      promote_due_scheduled_posts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      regenerate_venue_checkin_qr: {
        Args: { p_venue_id: string }
        Returns: string
      }
      get_my_checkin_candidates_for_qr: {
        Args: { p_qr_token: string }
        Returns: Json
      }
      self_check_in_booking: {
        Args: { p_booking_id: string; p_qr_token: string }
        Returns: Json
      }
      process_booking_lifecycle_sweeps: {
        Args: { p_venue_id?: string | null }
        Returns: Json
      }
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      app_config: {
        Row: {
          commission_rate: number
          default_search_radius_km: number
          hold_expiry_minutes: number
          id: number
          updated_at: string
        }
        Insert: {
          commission_rate?: number
          default_search_radius_km?: number
          hold_expiry_minutes?: number
          id: number
          updated_at?: string
        }
        Update: {
          commission_rate?: number
          default_search_radius_km?: number
          hold_expiry_minutes?: number
          id?: number
          updated_at?: string
        }
        Relationships: []
      }
      bookings: {
        Row: {
          booking_ref: string
          booking_source: string
          check_in_code: string | null
          check_in_method: string | null
          checked_in_at: string | null
          checked_in_by: string | null
          commission_amount_snapshot: number
          created_at: string
          customer_id: string
          end_time: string | null
          id: string
          manual_discount_amount: number
          needs_refund: boolean
          payment_gateway_ref: string | null
          payment_status: Database["public"]["Enums"]["payment_status"]
          refund_reason: string | null
          resource_id: string
          slot_id: string | null
          start_time: string | null
          status: Database["public"]["Enums"]["booking_status"]
          total_charged: number
          updated_at: string
          venue_id: string
          venue_payout_amount: number
        }
        Insert: {
          booking_ref: string
          booking_source?: string
          check_in_code?: string | null
          check_in_method?: string | null
          checked_in_at?: string | null
          checked_in_by?: string | null
          commission_amount_snapshot?: number
          created_at?: string
          customer_id: string
          end_time?: string | null
          id?: string
          manual_discount_amount?: number
          needs_refund?: boolean
          payment_gateway_ref?: string | null
          payment_status?: Database["public"]["Enums"]["payment_status"]
          refund_reason?: string | null
          resource_id: string
          slot_id?: string | null
          start_time?: string | null
          status?: Database["public"]["Enums"]["booking_status"]
          total_charged: number
          updated_at?: string
          venue_id: string
          venue_payout_amount: number
        }
        Update: {
          booking_ref?: string
          booking_source?: string
          check_in_code?: string | null
          check_in_method?: string | null
          checked_in_at?: string | null
          checked_in_by?: string | null
          commission_amount_snapshot?: number
          created_at?: string
          customer_id?: string
          end_time?: string | null
          id?: string
          manual_discount_amount?: number
          needs_refund?: boolean
          payment_gateway_ref?: string | null
          payment_status?: Database["public"]["Enums"]["payment_status"]
          refund_reason?: string | null
          resource_id?: string
          slot_id?: string | null
          start_time?: string | null
          status?: Database["public"]["Enums"]["booking_status"]
          total_charged?: number
          updated_at?: string
          venue_id?: string
          venue_payout_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "bookings_court_id_fkey"
            columns: ["resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "slots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      hold_logs: {
        Row: {
          created_at: string
          end_time: string
          id: string
          resource_id: string
          start_time: string
          user_id: string
        }
        Insert: {
          created_at?: string
          end_time?: string
          id?: string
          resource_id: string
          start_time?: string
          user_id: string
        }
        Update: {
          created_at?: string
          end_time?: string
          id?: string
          resource_id?: string
          start_time?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hold_logs_resource_id_fkey"
            columns: ["resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hold_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string
          category: string
          created_at: string
          href: string | null
          id: string
          is_read: boolean
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body: string
          category?: string
          created_at?: string
          href?: string | null
          id?: string
          is_read?: boolean
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string
          category?: string
          created_at?: string
          href?: string | null
          id?: string
          is_read?: boolean
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_admin_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          role_id: string
          status: string
          token: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          role_id: string
          status?: string
          token: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          role_id?: string
          status?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_admin_invites_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "platform_admin_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admin_roles: {
        Row: {
          created_at: string
          id: string
          is_system_preset: boolean
          name: string
          permissions: Json
          slug: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_system_preset?: boolean
          name: string
          permissions?: Json
          slug: string
        }
        Update: {
          created_at?: string
          id?: string
          is_system_preset?: boolean
          name?: string
          permissions?: Json
          slug?: string
        }
        Relationships: []
      }
      platform_admins: {
        Row: {
          assigned_by: string | null
          created_at: string
          id: string
          is_active: boolean
          role_id: string
          user_id: string
        }
        Insert: {
          assigned_by?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          role_id: string
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          role_id?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          metadata: Json
          target_id: string | null
          target_type: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          metadata?: Json
          target_id?: string | null
          target_type: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          metadata?: Json
          target_id?: string | null
          target_type?: string
        }
        Relationships: []
      }
      partner_payouts: {
        Row: {
          created_at: string
          currency: string
          gross_amount: number
          id: string
          net_amount: number
          owner_id: string
          paid_at: string | null
          payout_method: string | null
          period_end: string
          period_start: string
          platform_fee: number
          reference_code: string | null
          status: string
          venue_id: string
        }
        Insert: {
          created_at?: string
          currency?: string
          gross_amount?: number
          id?: string
          net_amount?: number
          owner_id: string
          paid_at?: string | null
          payout_method?: string | null
          period_end: string
          period_start: string
          platform_fee?: number
          reference_code?: string | null
          status?: string
          venue_id: string
        }
        Update: {
          created_at?: string
          currency?: string
          gross_amount?: number
          id?: string
          net_amount?: number
          owner_id?: string
          paid_at?: string | null
          payout_method?: string | null
          period_end?: string
          period_start?: string
          platform_fee?: number
          reference_code?: string | null
          status?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_payouts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          id: string
          must_change_password: boolean
          name: string
          phone: string | null
          platform_permissions: Json | null
          role: Database["public"]["Enums"]["user_role"]
          subscription_tier: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          id: string
          must_change_password?: boolean
          name: string
          phone?: string | null
          platform_permissions?: Json | null
          role?: Database["public"]["Enums"]["user_role"]
          subscription_tier?: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          id?: string
          must_change_password?: boolean
          name?: string
          phone?: string | null
          platform_permissions?: Json | null
          role?: Database["public"]["Enums"]["user_role"]
          subscription_tier?: string
          updated_at?: string
        }
        Relationships: []
      }
      resources: {
        Row: {
          auto_fallback_on_maintenance: boolean
          bundle_discount_type: string
          bundle_discount_value: number
          category: string | null
          container_booking_mode: string
          created_at: string
          hourly_rate: number
          id: string
          is_active: boolean | null
          is_zone: boolean
          layout_position: Json | null
          metadata: Json
          name: string
          operational_status: string
          parent_id: string | null
          sort_order: number
          sport_id: string | null
          updated_at: string
          venue_id: string
        }
        Insert: {
          auto_fallback_on_maintenance?: boolean
          bundle_discount_type?: string
          bundle_discount_value?: number
          category?: string | null
          container_booking_mode?: string
          created_at?: string
          hourly_rate?: number
          id?: string
          is_active?: boolean | null
          is_zone?: boolean
          layout_position?: Json | null
          metadata?: Json
          name: string
          operational_status?: string
          parent_id?: string | null
          sort_order?: number
          sport_id?: string | null
          updated_at?: string
          venue_id: string
        }
        Update: {
          auto_fallback_on_maintenance?: boolean
          bundle_discount_type?: string
          bundle_discount_value?: number
          category?: string | null
          container_booking_mode?: string
          created_at?: string
          hourly_rate?: number
          id?: string
          is_active?: boolean | null
          is_zone?: boolean
          layout_position?: Json | null
          metadata?: Json
          name?: string
          operational_status?: string
          parent_id?: string | null
          sort_order?: number
          sport_id?: string | null
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "courts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resources_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["id"]
          },
        ]
      }
      slots: {
        Row: {
          court_id: string
          date: string
          end_time: string
          held_by: string | null
          held_until: string | null
          id: string
          start_time: string
          status: Database["public"]["Enums"]["slot_status"]
        }
        Insert: {
          court_id: string
          date: string
          end_time: string
          held_by?: string | null
          held_until?: string | null
          id?: string
          start_time: string
          status?: Database["public"]["Enums"]["slot_status"]
        }
        Update: {
          court_id?: string
          date?: string
          end_time?: string
          held_by?: string | null
          held_until?: string | null
          id?: string
          start_time?: string
          status?: Database["public"]["Enums"]["slot_status"]
        }
        Relationships: [
          {
            foreignKeyName: "slots_court_id_fkey"
            columns: ["court_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slots_held_by_fkey"
            columns: ["held_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_applications: {
        Row: {
          admin_notes: string | null
          applicant_email: string | null
          applicant_name: string
          applicant_user_id: string | null
          business_email: string | null
          business_phone: string | null
          business_whatsapp: string | null
          city: string | null
          cnic: string | null
          created_at: string
          description: string | null
          email: string
          email_verified_at: string | null
          id: string
          last_notified_at: string | null
          last_notified_status: string | null
          latitude: number | null
          longitude: number | null
          phone: string
          primary_category: string | null
          rejection_reason: string | null
          status: Database["public"]["Enums"]["application_status"]
          updated_at: string
          venue_address: string
          venue_name: string
          verification_expires_at: string | null
          verification_images: string[]
          verification_token_hash: string | null
        }
        Insert: {
          admin_notes?: string | null
          applicant_email?: string | null
          applicant_name: string
          applicant_user_id?: string | null
          business_email?: string | null
          business_phone?: string | null
          business_whatsapp?: string | null
          city?: string | null
          cnic?: string | null
          created_at?: string
          description?: string | null
          email: string
          email_verified_at?: string | null
          id?: string
          last_notified_at?: string | null
          last_notified_status?: string | null
          latitude?: number | null
          longitude?: number | null
          phone: string
          primary_category?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["application_status"]
          updated_at?: string
          venue_address: string
          venue_name: string
          verification_expires_at?: string | null
          verification_images?: string[]
          verification_token_hash?: string | null
        }
        Update: {
          admin_notes?: string | null
          applicant_email?: string | null
          applicant_name?: string
          applicant_user_id?: string | null
          business_email?: string | null
          business_phone?: string | null
          business_whatsapp?: string | null
          city?: string | null
          cnic?: string | null
          created_at?: string
          description?: string | null
          email?: string
          email_verified_at?: string | null
          id?: string
          last_notified_at?: string | null
          last_notified_status?: string | null
          latitude?: number | null
          longitude?: number | null
          phone?: string
          primary_category?: string | null
          rejection_reason?: string | null
          status?: Database["public"]["Enums"]["application_status"]
          updated_at?: string
          venue_address?: string
          venue_name?: string
          verification_expires_at?: string | null
          verification_images?: string[]
          verification_token_hash?: string | null
        }
        Relationships: []
      }
      venue_extras: {
        Row: {
          billing_type: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          price: number
          scope: string
          venue_id: string
        }
        Insert: {
          billing_type: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          price: number
          scope?: string
          venue_id: string
        }
        Update: {
          billing_type?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          price?: number
          scope?: string
          venue_id?: string
        }
        Relationships: []
      }
      resource_extras: {
        Row: {
          extra_id: string
          resource_id: string
        }
        Insert: {
          extra_id: string
          resource_id: string
        }
        Update: {
          extra_id?: string
          resource_id?: string
        }
        Relationships: []
      }
      booking_extras: {
        Row: {
          billing_type_snapshot: string
          booking_id: string
          extra_id: string
          id: string
          line_total: number
          quantity: number
          unit_price_snapshot: number
        }
        Insert: {
          billing_type_snapshot: string
          booking_id: string
          extra_id: string
          id?: string
          line_total: number
          quantity: number
          unit_price_snapshot: number
        }
        Update: {
          billing_type_snapshot?: string
          booking_id?: string
          extra_id?: string
          id?: string
          line_total?: number
          quantity?: number
          unit_price_snapshot?: number
        }
        Relationships: []
      }
      venue_audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          metadata: Json
          venue_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          metadata?: Json
          venue_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          metadata?: Json
          venue_id?: string
        }
        Relationships: []
      }
      venue_members: {
        Row: {
          created_at: string
          id: string
          invited_by: string | null
          is_active: boolean
          role_id: string
          user_id: string
          venue_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          invited_by?: string | null
          is_active?: boolean
          role_id: string
          user_id: string
          venue_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invited_by?: string | null
          is_active?: boolean
          role_id?: string
          user_id?: string
          venue_id?: string
        }
        Relationships: []
      }
      venue_post_comment_reports: {
        Row: {
          comment_id: string
          created_at: string
          id: string
          reason: string
          reporter_id: string
          status: string
        }
        Insert: {
          comment_id: string
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          status?: string
        }
        Update: {
          comment_id?: string
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_post_comment_reports_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "venue_post_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_post_comments: {
        Row: {
          body: string
          created_at: string
          id: string
          parent_comment_id: string | null
          post_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_post_comments_parent_comment_id_fkey"
            columns: ["parent_comment_id"]
            isOneToOne: false
            referencedRelation: "venue_post_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venue_post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "venue_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_post_likes: {
        Row: {
          created_at: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "venue_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_post_registrations: {
        Row: {
          created_at: string
          id: string
          post_id: string
          responses: Json
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          responses: Json
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          responses?: Json
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_post_registrations_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "venue_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_posts: {
        Row: {
          author_id: string
          content: string
          created_at: string
          has_registration: boolean
          id: string
          image_public_id: string | null
          image_url: string | null
          published_at: string | null
          registration_fields: Json
          registration_title: string | null
          scheduled_for: string | null
          status: string
          updated_at: string
          venue_id: string
        }
        Insert: {
          author_id: string
          content: string
          created_at?: string
          has_registration?: boolean
          id?: string
          image_public_id?: string | null
          image_url?: string | null
          published_at?: string | null
          registration_fields?: Json
          registration_title?: string | null
          scheduled_for?: string | null
          status?: string
          updated_at?: string
          venue_id: string
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          has_registration?: boolean
          id?: string
          image_public_id?: string | null
          image_url?: string | null
          published_at?: string | null
          registration_fields?: Json
          registration_title?: string | null
          scheduled_for?: string | null
          status?: string
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_posts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_review_replies: {
        Row: {
          author_id: string
          body: string
          created_at: string
          id: string
          review_id: string
          updated_at: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          id?: string
          review_id: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          id?: string
          review_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_review_replies_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: true
            referencedRelation: "venue_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_review_reports: {
        Row: {
          created_at: string
          id: string
          reason: string
          reporter_id: string
          review_id: string
          status: string
        }
        Insert: {
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          review_id: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          review_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_review_reports_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "venue_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_reviews: {
        Row: {
          author_id: string
          author_name: string
          comment: string
          created_at: string
          id: string
          rating: number
          tags: string[]
          updated_at: string
          venue_id: string
        }
        Insert: {
          author_id: string
          author_name: string
          comment: string
          created_at?: string
          id?: string
          rating: number
          tags?: string[]
          updated_at?: string
          venue_id: string
        }
        Update: {
          author_id?: string
          author_name?: string
          comment?: string
          created_at?: string
          id?: string
          rating?: number
          tags?: string[]
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_reviews_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_roles: {
        Row: {
          created_at: string
          id: string
          is_system_preset: boolean
          name: string
          permissions: Json
          slug: string
          venue_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          is_system_preset?: boolean
          name: string
          permissions?: Json
          slug: string
          venue_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_system_preset?: boolean
          name?: string
          permissions?: Json
          slug?: string
          venue_id?: string | null
        }
        Relationships: []
      }
      venue_team: {
        Row: {
          created_at: string | null
          id: string
          permissions: Json
          updated_at: string | null
          user_id: string
          venue_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          permissions?: Json
          updated_at?: string | null
          user_id: string
          venue_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          permissions?: Json
          updated_at?: string | null
          user_id?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_team_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venue_team_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venues: {
        Row: {
          address: string
          amenities: Json
          area_id: string | null
          avatar_url: string | null
          avg_rating: number
          banner_url: string | null
          brand_group_id: string | null
          business_email: string | null
          business_phone: string | null
          business_whatsapp: string | null
          checkin_qr_token: string
          coordinates: unknown
          created_at: string
          description: string | null
          id: string
          latitude: number | null
          longitude: number | null
          max_advance_booking_days: number | null
          name: string
          operating_hours: Json | null
          owner_id: string | null
          pending_owner_email: string | null
          slug: string
          status: Database["public"]["Enums"]["venue_status"]
          subscription_tier: string | null
          updated_at: string
        }
        Insert: {
          address: string
          amenities?: Json
          area_id?: string | null
          avatar_url?: string | null
          avg_rating?: number
          banner_url?: string | null
          brand_group_id?: string | null
          business_email?: string | null
          business_phone?: string | null
          business_whatsapp?: string | null
          checkin_qr_token?: string
          coordinates: unknown
          created_at?: string
          description?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          max_advance_booking_days?: number | null
          name: string
          operating_hours?: Json | null
          owner_id?: string | null
          pending_owner_email?: string | null
          slug: string
          status?: Database["public"]["Enums"]["venue_status"]
          subscription_tier?: string | null
          updated_at?: string
        }
        Update: {
          address?: string
          amenities?: Json
          area_id?: string | null
          avatar_url?: string | null
          avg_rating?: number
          banner_url?: string | null
          brand_group_id?: string | null
          business_email?: string | null
          business_phone?: string | null
          business_whatsapp?: string | null
          checkin_qr_token?: string
          coordinates?: unknown
          created_at?: string
          description?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          max_advance_booking_days?: number | null
          name?: string
          operating_hours?: Json | null
          owner_id?: string | null
          pending_owner_email?: string | null
          slug?: string
          status?: Database["public"]["Enums"]["venue_status"]
          subscription_tier?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "venues_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      promote_due_scheduled_posts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      regenerate_venue_checkin_qr: {
        Args: { p_venue_id: string }
        Returns: string
      }
      get_my_checkin_candidates_for_qr: {
        Args: { p_qr_token: string }
        Returns: Json
      }
      self_check_in_booking: {
        Args: { p_booking_id: string; p_qr_token: string }
        Returns: Json
      }
      process_booking_lifecycle_sweeps: {
        Args: { p_venue_id?: string | null }
        Returns: Json
      }
      approve_venue_application: {
        Args: { p_application_id: string; p_notes?: string }
        Returns: string
      }
      calculate_resource_hourly_rate: {
        Args: { p_resource_id: string }
        Returns: number
      }
      claim_pending_venue_ownership: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      confirm_booking_with_payment: {
        Args: {
          p_amount_paid: number
          p_booking_id: string
          p_gateway_ref: string
        }
        Returns: string
      }
      get_available_time_chips: {
        Args: { p_category: string; p_target_date: string; p_venue_id: string }
        Returns: Json
      }
      get_my_platform_admin_context: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_venue_permissions: {
        Args: { p_venue_id: string }
        Returns: Json
      }
      get_venue_analytics: {
        Args: { p_end_ts: string; p_start_ts: string; p_venue_id: string }
        Returns: Json
      }
      has_platform_permission: {
        Args: { p_permission: string }
        Returns: boolean
      }
      has_venue_permission: {
        Args: { p_permission: string; p_venue_id: string }
        Returns: boolean
      }
      hold_resource_time: {
        Args: {
          p_end_time: string
          p_resource_id: string
          p_start_time: string
          p_user_id: string
        }
        Returns: string
      }
      hold_slot: {
        Args: { p_court_id: string; p_date: string; p_start_time: string }
        Returns: {
          held_until: string
          slot_id: string
        }[]
      }
      is_admin: { Args: never; Returns: boolean }
      reject_venue_application: {
        Args: { p_application_id: string; p_reason: string }
        Returns: undefined
      }
      release_expired_holds: { Args: never; Returns: undefined }
      search_venues_nearby: {
        Args: { p_lat: number; p_lon: number; p_radius_km: number }
        Returns: {
          address: string
          amenities: Json
          avg_rating: number
          distance_km: number
          id: string
          images: Json
          name: string
          slug: string
        }[]
      }
    }
    Enums: {
      application_status:
        | "awaiting_email_verification"
        | "pending"
        | "approved"
        | "rejected"
      booking_status:
        | "pending"
        | "confirmed"
        | "checked_in"
        | "completed"
        | "cancelled_by_customer"
        | "cancelled_by_venue"
        | "no_show"
        | "expired"
      media_status: "pending" | "approved" | "rejected"
      notification_type:
        | "booking_confirmed"
        | "booking_cancelled"
        | "application_approved"
        | "application_rejected"
        | "system_alert"
      payment_status: "pending" | "paid" | "failed" | "refunded"
      slot_status: "available" | "held" | "booked" | "blocked" | "maintenance"
      user_role:
        | "customer"
        | "venue_owner"
        | "venue_staff"
        | "admin"
        | "super_admin"
      venue_status:
        | "draft"
        | "submitted"
        | "under_review"
        | "approved"
        | "published"
        | "rejected"
        | "suspended"
        | "archived"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      application_status: ["awaiting_email_verification", "pending", "approved", "rejected"],
      booking_status: [
        "pending",
        "confirmed",
        "checked_in",
        "completed",
        "cancelled_by_customer",
        "cancelled_by_venue",
        "no_show",
        "expired",
      ],
      media_status: ["pending", "approved", "rejected"],
      notification_type: [
        "booking_confirmed",
        "booking_cancelled",
        "application_approved",
        "application_rejected",
        "system_alert",
      ],
      payment_status: ["pending", "paid", "failed", "refunded"],
      slot_status: ["available", "held", "booked", "blocked", "maintenance"],
      user_role: [
        "customer",
        "venue_owner",
        "venue_staff",
        "admin",
        "super_admin",
      ],
      venue_status: [
        "draft",
        "submitted",
        "under_review",
        "approved",
        "published",
        "rejected",
        "suspended",
        "archived",
      ],
    },
  },
} as const

