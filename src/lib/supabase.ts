import { createClient } from '@supabase/supabase-js';

let supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// 如果环境变量未配置或仍为占位符，提供一个合法的 fallback 避免页面直接白屏崩溃
if (!supabaseUrl || supabaseUrl === 'your_supabase_url_here' || !supabaseUrl.startsWith('http')) {
  console.warn('⚠️ 警告: 尚未配置真实的 Supabase URL。应用目前使用的是占位符配置，暂无法进行数据同步。请在 .env.local 中填入真实的 VITE_SUPABASE_URL。');
  supabaseUrl = 'https://placeholder.supabase.co'; // 仅仅用于通过 Supabase 的初始合法性校验
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
