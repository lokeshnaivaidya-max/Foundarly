export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      consultants: {
        Row: {
          id: string
          name: string
          title: string
          bio: string
          expertise: string[]
          pricing_30: number
          pricing_60: number
          image_url: string | null
          gender: 'male' | 'female'
          is_active: boolean
          created_at: string
          email?: string | null
          location?: string | null
          qualification?: string | null
          experience?: string | null
          preferred_time?: string | null
          languages?: string[] | null
          categories?: string[] | null
          availability?: string | null
          availability_settings?: Json | null
          social_links?: Json | null
        }
        Insert: {
          id?: string
          name: string
          title: string
          bio: string
          expertise: string[]
          pricing_30: number
          pricing_60: number
          image_url?: string | null
          gender?: 'male' | 'female'
          is_active?: boolean
          created_at?: string
          email?: string | null
          location?: string | null
          qualification?: string | null
          experience?: string | null
          preferred_time?: string | null
          languages?: string[] | null
          categories?: string[] | null
          availability?: string | null
          availability_settings?: Json | null
          social_links?: Json | null
        }
        Update: {
          id?: string
          name?: string
          title?: string
          bio?: string
          expertise?: string[]
          pricing_30?: number
          pricing_60?: number
          image_url?: string | null
          gender?: 'male' | 'female'
          is_active?: boolean
          created_at?: string
          email?: string | null
          location?: string | null
          qualification?: string | null
          experience?: string | null
          preferred_time?: string | null
          languages?: string[] | null
          categories?: string[] | null
          availability?: string | null
          availability_settings?: Json | null
          social_links?: Json | null
        }
        Relationships: []
      }
      categories: {
        Row: {
          id: string
          name: string
          slug?: string | null
          description: string | null
          display_order: number
          image_url: string | null
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          slug?: string | null
          description?: string | null
          display_order?: number
          image_url?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          name?: string
          slug?: string | null
          description?: string | null
          display_order?: number
          image_url?: string | null
          created_at?: string
        }
        Relationships: []
      }
      referral_codes: {
        Row: {
          id: string
          code: string
          discount_type: 'percentage' | 'fixed'
          discount_value: number
          created_by_user_id: string | null
          is_active: boolean
          usage_limit: number | null
          times_used: number
          created_at: string
        }
        Insert: {
          id?: string
          code: string
          discount_type: 'percentage' | 'fixed'
          discount_value: number
          created_by_user_id?: string | null
          is_active?: boolean
          usage_limit?: number | null
          times_used?: number
          created_at?: string
        }
        Update: {
          id?: string
          code?: string
          discount_type?: 'percentage' | 'fixed'
          discount_value?: number
          created_by_user_id?: string | null
          is_active?: boolean
          usage_limit?: number | null
          times_used?: number
          created_at?: string
        }
        Relationships: []
      }
      referral_usages: {
        Row: {
          id: string
          referral_code_id: string | null
          code: string
          booking_id: string | null
          user_email: string
          user_id: string | null
          referrer_user_id: string | null
          discount_amount: number
          original_price: number
          final_price: number
          created_at: string
        }
        Insert: {
          id?: string
          referral_code_id?: string | null
          code: string
          booking_id?: string | null
          user_email: string
          user_id?: string | null
          referrer_user_id?: string | null
          discount_amount?: number
          original_price: number
          final_price: number
          created_at?: string
        }
        Update: {
          id?: string
          referral_code_id?: string | null
          code?: string
          booking_id?: string | null
          user_email?: string
          user_id?: string | null
          referrer_user_id?: string | null
          discount_amount?: number
          original_price?: number
          final_price?: number
          created_at?: string
        }
        Relationships: []
      }
      bookings: {
        Row: {
          id: string
          user_id: string | null
          consultant_id: string
          name: string
          email: string
          date: string | null
          time: string | null
          message: string | null
          status: 'pending' | 'pending_approval' | 'approved_awaiting_schedule' | 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'rejected' | 'missed'
          payment_status: 'pending' | 'paid' | 'refunded' | 'rejected' | 'failed'
          session_duration: number | null
          session_price: number | null
          meeting_room_id: string | null
          approved_at?: string | null
          approved_by?: string | null
          scheduled_at?: string | null
          scheduled_by?: string | null
          schedule_version?: number | null
          consultant_notified_at?: string | null
          consultant_notified_version?: number | null
          consultant_email_status?: string | null
          consultant_email_message_id?: string | null
          consultant_email_error?: string | null
          client_notified_at?: string | null
          client_notified_version?: number | null
          client_email_status?: string | null
          client_email_message_id?: string | null
          client_email_error?: string | null
          admin_schedule_notes?: string | null
          rejection_reason?: string | null
          meeting_started_at?: string | null
          meeting_ended_at?: string | null
          original_date?: string | null
          original_time?: string | null
          reschedule_status?: string | null
          reschedule_requested_by?: string | null
          reschedule_reason?: string | null
          reschedule_requested_at?: string | null
          reschedule_count?: number | null
          created_at: string
          updated_at?: string
        }
        Insert: {
          id?: string
          user_id?: string | null
          consultant_id: string
          name: string
          email: string
          date?: string | null
          time?: string | null
          message?: string | null
          status?: 'pending' | 'pending_approval' | 'approved_awaiting_schedule' | 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'rejected' | 'missed'
          payment_status?: 'pending' | 'paid' | 'refunded' | 'rejected' | 'failed'
          session_duration?: number | null
          session_price?: number | null
          meeting_room_id?: string | null
          approved_at?: string | null
          approved_by?: string | null
          scheduled_at?: string | null
          scheduled_by?: string | null
          schedule_version?: number | null
          consultant_notified_at?: string | null
          consultant_notified_version?: number | null
          consultant_email_status?: string | null
          consultant_email_message_id?: string | null
          consultant_email_error?: string | null
          client_notified_at?: string | null
          client_notified_version?: number | null
          client_email_status?: string | null
          client_email_message_id?: string | null
          client_email_error?: string | null
          admin_schedule_notes?: string | null
          rejection_reason?: string | null
          meeting_started_at?: string | null
          meeting_ended_at?: string | null
          original_date?: string | null
          original_time?: string | null
          reschedule_status?: string | null
          reschedule_requested_by?: string | null
          reschedule_reason?: string | null
          reschedule_requested_at?: string | null
          reschedule_count?: number | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string | null
          consultant_id?: string
          name?: string
          email?: string
          date?: string | null
          time?: string | null
          message?: string | null
          status?: 'pending' | 'pending_approval' | 'approved_awaiting_schedule' | 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'rejected' | 'missed'
          payment_status?: 'pending' | 'paid' | 'refunded' | 'rejected' | 'failed'
          session_duration?: number | null
          session_price?: number | null
          meeting_room_id?: string | null
          approved_at?: string | null
          approved_by?: string | null
          scheduled_at?: string | null
          scheduled_by?: string | null
          schedule_version?: number | null
          consultant_notified_at?: string | null
          consultant_notified_version?: number | null
          consultant_email_status?: string | null
          consultant_email_message_id?: string | null
          consultant_email_error?: string | null
          client_notified_at?: string | null
          client_notified_version?: number | null
          client_email_status?: string | null
          client_email_message_id?: string | null
          client_email_error?: string | null
          admin_schedule_notes?: string | null
          rejection_reason?: string | null
          meeting_started_at?: string | null
          meeting_ended_at?: string | null
          original_date?: string | null
          original_time?: string | null
          reschedule_status?: string | null
          reschedule_requested_by?: string | null
          reschedule_reason?: string | null
          reschedule_requested_at?: string | null
          reschedule_count?: number | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      reschedule_requests: {
        Row: {
          id: string
          booking_id: string
          requested_by_user_id: string | null
          requester_role: 'client' | 'consultant'
          client_name: string | null
          client_email: string | null
          client_phone: string | null
          consultant_id: string | null
          consultant_name: string | null
          consultant_email: string | null
          consultant_phone: string | null
          original_date: string
          original_time: string
          proposed_date: string
          proposed_time: string
          reason: string
          status: 'pending_review' | 'awaiting_consultant_confirmation' | 'approved' | 'rejected' | 'cancelled'
          admin_notes: string | null
          consultant_confirmed: boolean
          consultant_confirmed_at: string | null
          final_date: string | null
          final_time: string | null
          rejection_reason: string | null
          resolved_by: string | null
          resolved_at: string | null
          resulting_schedule_version: number | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          booking_id: string
          requested_by_user_id?: string | null
          requester_role: 'client' | 'consultant'
          client_name?: string | null
          client_email?: string | null
          client_phone?: string | null
          consultant_id?: string | null
          consultant_name?: string | null
          consultant_email?: string | null
          consultant_phone?: string | null
          original_date: string
          original_time: string
          proposed_date: string
          proposed_time: string
          reason: string
          status?: 'pending_review' | 'awaiting_consultant_confirmation' | 'approved' | 'rejected' | 'cancelled'
          admin_notes?: string | null
          consultant_confirmed?: boolean
          consultant_confirmed_at?: string | null
          final_date?: string | null
          final_time?: string | null
          rejection_reason?: string | null
          resolved_by?: string | null
          resolved_at?: string | null
          resulting_schedule_version?: number | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          booking_id?: string
          requested_by_user_id?: string | null
          requester_role?: 'client' | 'consultant'
          client_name?: string | null
          client_email?: string | null
          client_phone?: string | null
          consultant_id?: string | null
          consultant_name?: string | null
          consultant_email?: string | null
          consultant_phone?: string | null
          original_date?: string
          original_time?: string
          proposed_date?: string
          proposed_time?: string
          reason?: string
          status?: 'pending_review' | 'awaiting_consultant_confirmation' | 'approved' | 'rejected' | 'cancelled'
          admin_notes?: string | null
          consultant_confirmed?: boolean
          consultant_confirmed_at?: string | null
          final_date?: string | null
          final_time?: string | null
          rejection_reason?: string | null
          resolved_by?: string | null
          resolved_at?: string | null
          resulting_schedule_version?: number | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      testimonials: {
        Row: {
          id: string
          client_name: string
          designation: string
          company: string | null
          review: string
          rating: number
          image_url: string | null
          status: 'published' | 'draft'
          consultant_id: string | null
          booking_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          client_name: string
          designation: string
          company?: string | null
          review: string
          rating: number
          image_url?: string | null
          status?: 'published' | 'draft'
          consultant_id?: string | null
          booking_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          client_name?: string
          designation?: string
          company?: string | null
          review?: string
          rating?: number
          image_url?: string | null
          status?: 'published' | 'draft'
          consultant_id?: string | null
          booking_id?: string | null
          created_at?: string
        }
        Relationships: []
      }
      blog: {
        Row: {
          id: string
          title: string
          content: string
          featured_image: string | null
          meta_title: string | null
          meta_description: string | null
          status: 'published' | 'draft'
          created_at: string
        }
        Insert: {
          id?: string
          title: string
          content: string
          featured_image?: string | null
          meta_title?: string | null
          meta_description?: string | null
          status?: 'published' | 'draft'
          created_at?: string
        }
        Update: {
          id?: string
          title?: string
          content?: string
          featured_image?: string | null
          meta_title?: string | null
          meta_description?: string | null
          status?: 'published' | 'draft'
          created_at?: string
        }
        Relationships: []
      }
      content_sections: {
        Row: {
          id: string
          section_name: string
          title: string
          subtitle: string | null
          description: string | null
          button_text: string | null
          updated_at: string
        }
        Insert: {
          id?: string
          section_name: string
          title: string
          subtitle?: string | null
          description?: string | null
          button_text?: string | null
          updated_at?: string
        }
        Update: {
          id?: string
          section_name?: string
          title?: string
          subtitle?: string | null
          description?: string | null
          button_text?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      site_settings: {
        Row: {
          id: string
          setting_key: string
          setting_value: string | null
          updated_at: string
        }
        Insert: {
          id?: string
          setting_key: string
          setting_value?: string | null
          updated_at?: string
        }
        Update: {
          id?: string
          setting_key?: string
          setting_value?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          id: string
          role: 'super_admin' | 'developer_admin' | 'admin' | 'consultant' | 'client'
          full_name: string | null
          created_at: string
        }
        Insert: {
          id: string
          role?: 'super_admin' | 'developer_admin' | 'admin' | 'consultant' | 'client'
          full_name?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          role?: 'super_admin' | 'developer_admin' | 'admin' | 'consultant' | 'client'
          full_name?: string | null
          created_at?: string
        }
        Relationships: []
      }
      consultant_applications: {
        Row: {
          id: string
          name: string
          age: number
          gender: 'male' | 'female'
          qualification: string
          current_job: string
          location: string
          experience: string
          preferred_session_timing: string | null
          email: string
          phone: string
          whatsapp: string
          linkedin_url: string | null
          status: 'pending' | 'approved' | 'rejected'
          admin_notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          age: number
          gender: 'male' | 'female'
          qualification: string
          current_job: string
          location: string
          experience: string
          preferred_session_timing?: string | null
          email: string
          phone: string
          whatsapp: string
          linkedin_url?: string | null
          status?: 'pending' | 'approved' | 'rejected'
          admin_notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          age?: number
          gender?: 'male' | 'female'
          qualification?: string
          current_job?: string
          location?: string
          experience?: string
          preferred_session_timing?: string | null
          email?: string
          phone?: string
          whatsapp?: string
          linkedin_url?: string | null
          status?: 'pending' | 'approved' | 'rejected'
          admin_notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      faqs: {
        Row: {
          id: string
          question: string
          answer: string
          order_index: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          question: string
          answer: string
          order_index?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          question?: string
          answer?: string
          order_index?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      page_content: {
        Row: {
          id: string
          page_key: string
          title: string
          content: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          page_key: string
          title: string
          content: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          page_key?: string
          title?: string
          content?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      pricing_tiers: {
        Row: {
          id: string
          name: string
          description: string | null
          price: number
          duration_minutes: number | null
          features: string[]
          is_popular: boolean
          is_active: boolean
          display_order: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          description?: string | null
          price: number
          duration_minutes?: number | null
          features?: string[]
          is_popular?: boolean
          is_active?: boolean
          display_order?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          description?: string | null
          price?: number
          duration_minutes?: number | null
          features?: string[]
          is_popular?: boolean
          is_active?: boolean
          display_order?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
  }
}
