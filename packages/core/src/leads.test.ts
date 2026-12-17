import { describe, expect, it } from 'vitest'
import { customFieldKey, normalizeEmail, parseBlocklistValue, suggestMapping } from './leads'

describe('CSV mapping', () => {
  it('maps Instantly, Smartlead and spreadsheet headers', () => {
    expect(
      suggestMapping(['Email', 'First Name', 'Last Name', 'Company Name', 'Website', 'Pain point']),
    ).toEqual({
      Email: 'email',
      'First Name': 'firstName',
      'Last Name': 'lastName',
      'Company Name': 'company',
      Website: 'website',
      'Pain point': 'custom:painPoint',
    })
    expect(
      suggestMapping(['email', 'first_name', 'company_name', 'phone_number', 'linkedin_profile']),
    ).toEqual({
      email: 'email',
      first_name: 'firstName',
      company_name: 'company',
      phone_number: 'phone',
      linkedin_profile: 'custom:linkedinProfile',
    })
    expect(suggestMapping(['Contact Email (work)', 'Name'])['Contact Email (work)']).toBe('email')
  })

  it('makes stable custom keys', () => {
    expect(customFieldKey('  Recent funding round ')).toBe('recentFundingRound')
    expect(customFieldKey('ICP-score')).toBe('iCPScore')
    expect(customFieldKey('***')).toBe('')
  })
})

describe('emails and blocklist values', () => {
  it('normalizes and validates', () => {
    expect(normalizeEmail('  Dana@Larkspur.CO ')).toBe('dana@larkspur.co')
    expect(normalizeEmail('mailto:<dana@larkspur.co>')).toBe('dana@larkspur.co')
    expect(normalizeEmail('dana@larkspur')).toBeNull()
    expect(normalizeEmail('not an email')).toBeNull()
  })
  it('accepts emails and domains', () => {
    expect(parseBlocklistValue('@Competitor.com')).toEqual({
      value: 'competitor.com',
      kind: 'domain',
    })
    expect(parseBlocklistValue('ceo@competitor.com')).toEqual({
      value: 'ceo@competitor.com',
      kind: 'email',
    })
    expect(parseBlocklistValue('nope')).toBeNull()
  })
})
