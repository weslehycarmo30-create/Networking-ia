import type { TerritoryRoom } from '../domain/models'

export type Screen = 'landing' | 'avatar' | 'city' | 'discover' | 'room' | 'saved' | 'profile'
export type NavigationState = { screen: Screen; territoryId?: string; profileId?: string }

export function navigateToTerritory(territory: TerritoryRoom): NavigationState {
  return { screen: 'room', territoryId: territory.id }
}

/**
 * OLIMPO-109: what the Android back button does on each screen. The screens live in React state,
 * not in the browser history, so without this the back button closed the app from inside a room.
 * 'exit' hands the press back to Android (the app goes to the background).
 */
export type BackAction = 'exit' | 'landing' | 'city' | 'close-discovery' | 'close-profile'
export function backAction(screen: Screen): BackAction {
  switch (screen) {
    case 'avatar': return 'landing'
    case 'room':
    case 'saved': return 'city'
    case 'discover': return 'close-discovery'
    case 'profile': return 'close-profile'
    default: return 'exit'
  }
}

export function selectedTerritory(id: string | undefined, territories: TerritoryRoom[]) {
  return territories.find((territory) => territory.id === id) ?? territories[0]
}
