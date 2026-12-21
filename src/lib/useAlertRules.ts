import { useCallback, useEffect, useState } from 'react'
import { RULE_COLS, type AlertRule } from './alerts'
import { supabase } from './supabase'

/** Alarmregeln eines Werts; Dialog und Chart teilen sie, damit neue und gelöschte Alarme sofort überall stimmen. */
export function useAlertRules(symbol: string) {
  const [got, setGot] = useState<{ symbol: string; rules: AlertRule[] }>({ symbol, rules: [] })
  const reload = useCallback(async () => {
    const { data } = await supabase.from('alert_rules').select(RULE_COLS).eq('symbol', symbol).order('created_at')
    setGot({ symbol, rules: (data ?? []) as AlertRule[] })
  }, [symbol])
  useEffect(() => {
    reload()
  }, [reload])
  return { rules: got.symbol === symbol ? got.rules : NONE, reload }
}

const NONE: AlertRule[] = []
