import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { readCache, writeCache } from './offline'
import type { Member } from './types'

/** Household members (names and photos), from the device's copy first, then the server. */
export function useMembers() {
  const [members, setMembers] = useState<Member[]>(() => readCache<Member[]>('members') ?? [])
  useEffect(() => {
    supabase
      .from('members')
      .select('user_id, display_name, avatar_url')
      .order('display_name')
      .then(({ data }) => {
        // Offline: keep the copy on the device.
        if (!data) return
        setMembers(data as Member[])
        writeCache('members', data)
      })
  }, [])
  return members
}

/** A member's photo (or their initial if there is no photo). */
export function Avatar({ member, label = member.display_name }: { member: Member; label?: string }) {
  return member.avatar_url ? (
    <img className="avatar" src={member.avatar_url} alt={label} title={label} width={24} height={24} referrerPolicy="no-referrer" />
  ) : (
    <span className="avatar initial" title={label} aria-label={label}>
      {member.display_name.slice(0, 1)}
    </span>
  )
}
