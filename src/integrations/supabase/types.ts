export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      crawl_runs: {
        Row: {
          details: NonNullable<Json>
          discovered_count: number
          enriched_count: number
          failed_count: number
          finished_at: string | null
          run_id: number
          source: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          details?: NonNullable<Json>
          discovered_count?: number
          enriched_count?: number
          failed_count?: number
          finished_at?: string | null
          run_id?: number
          source: string
          started_at?: string
        }
        Update: {
          details?: NonNullable<Json>
          discovered_count?: number
          enriched_count?: number
          failed_count?: number
          finished_at?: string | null
          run_id?: number
          source?: string
          started_at?: string
        }
        Relationships: []
      }
      creator_games: {
        Row: {
          creator_id: number
          creator_type: string
          discovered_at: string
          universe_id: number
        }
        ComputedFields: never
        Insert: {
          creator_id: number
          creator_type: string
          discovered_at?: string
          universe_id: number
        }
        Update: {
          creator_id?: number
          creator_type?: string
          discovered_at?: string
          universe_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "creator_games_creator_id_creator_type_fkey"
            columns: ["creator_id", "creator_type"]
            isOneToOne: false
            referencedRelation: "creators"
            referencedColumns: ["creator_id", "creator_type"]
          },
          {
            foreignKeyName: "creator_games_universe_id_fkey"
            columns: ["universe_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["universe_id"]
          },
        ]
      }
      creators: {
        Row: {
          created_at: string
          creator_id: number
          creator_type: string
          exhausted_at: string | null
          last_crawled_at: string | null
          name: string | null
          next_page_cursor: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          creator_id: number
          creator_type: string
          exhausted_at?: string | null
          last_crawled_at?: string | null
          name?: string | null
          next_page_cursor?: string | null
        }
        Update: {
          created_at?: string
          creator_id?: number
          creator_type?: string
          exhausted_at?: string | null
          last_crawled_at?: string | null
          name?: string | null
          next_page_cursor?: string | null
        }
        Relationships: []
      }
      discovery_cursors: {
        Row: {
          cursor: string | null
          last_error: string | null
          session_id: string | null
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cursor?: string | null
          last_error?: string | null
          session_id?: string | null
          source: string
          updated_at?: string
        }
        Update: {
          cursor?: string | null
          last_error?: string | null
          session_id?: string | null
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      discovery_queue: {
        Row: {
          attempts: number
          available_at: string
          completed_at: string | null
          creator_type: string | null
          last_error: string | null
          locked_at: string | null
          priority: number
          queue_id: number
          source: string
          target_id: number
          target_type: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          available_at?: string
          completed_at?: string | null
          creator_type?: string | null
          last_error?: string | null
          locked_at?: string | null
          priority?: number
          queue_id?: number
          source?: string
          target_id: number
          target_type: string
        }
        Update: {
          attempts?: number
          available_at?: string
          completed_at?: string | null
          creator_type?: string | null
          last_error?: string | null
          locked_at?: string | null
          priority?: number
          queue_id?: number
          source?: string
          target_id?: number
          target_type?: string
        }
        Relationships: []
      }
      games: {
        Row: {
          creator_id: number | null
          creator_name: string | null
          creator_type: string | null
          description: string
          discovered_at: string
          down_votes: number | null
          genre: string
          image: string | null
          last_seen_at: string
          max_players: number
          name: string
          place_id: number | null
          playing: number
          quality_status: string
          rating: number | null
          refreshed_at: string
          slug: string
          subgenre: string
          universe_id: number
          up_votes: number | null
          updated_at: string | null
          visits: number
        }
        ComputedFields: never
        Insert: {
          creator_id?: number | null
          creator_name?: string | null
          creator_type?: string | null
          description?: string
          discovered_at?: string
          down_votes?: number | null
          genre?: string
          image?: string | null
          last_seen_at?: string
          max_players?: number
          name: string
          place_id?: number | null
          playing?: number
          quality_status?: string
          rating?: number | null
          refreshed_at?: string
          slug: string
          subgenre?: string
          universe_id: number
          up_votes?: number | null
          updated_at?: string | null
          visits?: number
        }
        Update: {
          creator_id?: number | null
          creator_name?: string | null
          creator_type?: string | null
          description?: string
          discovered_at?: string
          down_votes?: number | null
          genre?: string
          image?: string | null
          last_seen_at?: string
          max_players?: number
          name?: string
          place_id?: number | null
          playing?: number
          quality_status?: string
          rating?: number | null
          refreshed_at?: string
          slug?: string
          subgenre?: string
          universe_id?: number
          up_votes?: number | null
          updated_at?: string | null
          visits?: number
        }
        Relationships: []
      }
      player_snapshots: {
        Row: {
          playing: number
          sampled_at: string
          universe_id: number
          visits: number
        }
        ComputedFields: never
        Insert: {
          playing: number
          sampled_at?: string
          universe_id: number
          visits: number
        }
        Update: {
          playing?: number
          sampled_at?: string
          universe_id?: number
          visits?: number
        }
        Relationships: [
          {
            foreignKeyName: "player_snapshots_universe_id_fkey"
            columns: ["universe_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["universe_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
    }
    Enums: {
      [_ in never]: never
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
  public: {
    Enums: {},
  },
} as const
