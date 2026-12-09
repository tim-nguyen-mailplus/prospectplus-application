/**
 * @fileOverview A Genkit tool for prospecting a website for contacts using Hunter.io.
 */

import { ai } from '@/ai/genkit';
import { addContactToLead, updateLeadDetails } from '@/services/firebase';
import { z } from 'genkit';
import type { Contact, Lead } from '@/lib/types';

import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';

const SocialLinksSchema = z.object({
  linkedIn: z.string().optional(),
  twitter: z.string().optional(),
  facebook: z.string().optional(),
  instagram: z.string().optional(),
});

const ContactSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  title: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
});

const ProspectWebsiteOutputSchema = z.object({
  logoUrl: z.string().optional().describe("The URL of the company's logo found on the website."),
  socialLinks: SocialLinksSchema.optional().describe("Social media links found on the website."),
  contacts: z.array(ContactSchema).optional().describe("Contacts found on the website."),
  siteAnalysis: z.string().optional().describe("A brief analysis of the website content for shipping-related keywords."),
  companyDescription: z.string().optional().describe("A brief description of the company's business based on website content."),
  searchKeywords: z.array(z.string()).optional().describe("A list of specific keywords describing the company's core business for a more precise search."),
});

const ProspectWebsiteInputSchema = z.object({
  leadId: z.string().describe('The ID of the lead to associate the contacts with.'),
  websiteUrl: z.string().describe('The URL of the website to prospect.'),
});

function extractDomain(url: string): string | null {
    try {
        const hostname = new URL(url).hostname;
        // Remove 'www.' if it exists
        return hostname.replace(/^www\./, '');
    } catch (error) {
        console.error("Invalid URL for domain extraction:", url, error);
        return null;
    }
}

/**
 * Extracts a name from an email address.
 * e.g., 'john.doe@example.com' -> 'John Doe'
 */
function extractNameFromEmail(email: string): string {
    try {
        if (!email.includes('@')) return 'N/A';
        const namePart = email.split('@')[0];
        const names = namePart.replace(/[._-]/g, ' ').split(' ');
        const capitalizedNames = names.map(name => name.charAt(0).toUpperCase() + name.slice(1));
        return capitalizedNames.join(' ');
    } catch (e) {
        return 'N/A'; // Fallback for weirdly formatted emails
    }
}

const summarizeWebsitePrompt = ai.definePrompt({
    name: 'summarizeWebsitePrompt',
    input: { schema: z.object({ siteContent: z.string() }) },
    output: { schema: z.object({ 
        summary: z.string().describe("A detailed description of the company's business, what they sell, and their target customers, based on the website content."),
        keywords: z.array(z.string()).describe("A list of 3-5 specific keywords that accurately describe the company's core business, suitable for a Google Maps search (e.g., 'handmade leather goods', 'organic pet food', 'construction safety equipment').")
    }) },
    prompt: `You are an expert business analyst. Based on the following website content, provide:
    1. A detailed description of the company's business, what they sell, and their target audience.
    2. A list of 3-5 specific keywords that accurately describe the company's core business, suitable for a targeted search.

    Website Content:
    """
    {{{siteContent}}}
    """
    `,
});


export const prospectWebsiteTool = ai.defineTool(
  {
    name: 'prospectWebsite',
    description: 'Analyzes a website to extract social media links, contact information (using Hunter.io API), and generates a company description with relevant search keywords. Saves new contacts to Firebase.',
    inputSchema: ProspectWebsiteInputSchema,
    outputSchema: ProspectWebsiteOutputSchema,
  },
  async ({ leadId, websiteUrl }) => {
    let companyDescription = '';
    let searchKeywords: string[] = [];
    let hunterData: any = {};
    
    // Step 1: Prospect for contacts and initial info using Hunter.io. This is the primary function.
    try {
        const apiKey = process.env.HUNTER_API_KEY;
        if (!apiKey) {
            throw new Error('Hunter.io API key is not configured.');
        }

        const domain = extractDomain(websiteUrl);
        if (!domain) {
            return { siteAnalysis: "Invalid website URL provided." };
        }
        
        console.log(`Prospecting domain: ${domain} for lead ${leadId} using Hunter.io`);
        const hunterUrl = `https://api.hunter.io/v2/domain-search?domain=${domain}&api_key=${apiKey}&type=personal&department=operations,management,executive`;

        const controller = new AbortController();
        const timeout = setTimeout(() => {
            controller.abort();
        }, 15000); // 15-second timeout for Hunter API

        let response;
        try {
            response = await fetch(hunterUrl, { signal: controller.signal as any });
        } finally {
            clearTimeout(timeout);
        }

        if (!response.ok) {
            const errorBody = await response.text();
            console.error(`Hunter.io API request failed with status: ${response.status}`, errorBody);
            // Don't throw, as we can still try AI summary.
        } else {
            hunterData = await response.json() as any;
            if (hunterData?.data?.description) {
              companyDescription = hunterData.data.description;
            }
        }
    } catch (error: any) {
        if (error.name === 'AbortError') {
            console.error('Non-critical error: Hunter.io API call timed out.');
        } else {
            console.error('Non-critical error during Hunter.io prospecting:', error);
        }
    }


    // Step 2: Fetch and analyze website content if Hunter didn't provide a description.
    if (!companyDescription) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => {
                controller.abort();
            }, 10000); // 10-second timeout

            const websiteResponse = await fetch(websiteUrl, { signal: controller.signal as any });
            
            clearTimeout(timeout);

            if (websiteResponse.ok) {
                const html = await websiteResponse.text();
                const textContent = html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                                        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
                                        .replace(/<[^>]+>/g, ' ')
                                        .replace(/\s+/g, ' ')
                                        .trim();
                
                if (textContent) {
                    const { output } = await summarizeWebsitePrompt({ siteContent: textContent.substring(0, 8000) });
                    if (output) {
                        if (output.summary) companyDescription = output.summary;
                        if (output.keywords) searchKeywords = output.keywords;
                    }
                }
            }
        } catch (error: any) {
             if (error.name === 'AbortError') {
                console.error('Non-critical error: Website content fetch timed out.');
            } else {
                console.error('Non-critical error fetching or summarizing website content:', error);
            }
        }
    }


    // Step 3: Process contacts and save to Firebase.
    try {
        const foundContacts = hunterData?.data?.emails?.map((emailInfo: any, index: number) => {
            const fullName = `${emailInfo.first_name || ''} ${emailInfo.last_name || ''}`.trim();
            return {
                id: `temp-${Date.now()}-${index}`, // Add a temporary unique ID
                name: fullName || extractNameFromEmail(emailInfo.value),
                title: emailInfo.position || 'N/A',
                email: emailInfo.value,
                phone: emailInfo.phone_number || 'N/A',
            };
        }) || [];

        console.log(`Found ${foundContacts.length} potential contacts from Hunter.io.`);

        // If the lead doesn't exist yet, we just return the found data without saving.
        if (leadId === 'new-lead-prospecting') {
            return {
                logoUrl: hunterData?.data?.logo_url,
                contacts: foundContacts,
                siteAnalysis: `Found ${foundContacts.length} potential contacts via Hunter.io.`,
                companyDescription: companyDescription,
                searchKeywords: searchKeywords,
            };
        }

        const leadDocRef = doc(firestore, 'leads', leadId);
        const leadDoc = await getDoc(leadDocRef);
        
        if (!leadDoc.exists()) {
            console.error(`Could not find lead with ID ${leadId}. Skipping contact processing.`);
            return {
                logoUrl: hunterData?.data?.logo_url,
                contacts: [],
                siteAnalysis: "Could not find associated lead in Firebase.",
                companyDescription: companyDescription,
                searchKeywords: searchKeywords,
            };
        }
        const lead = leadDoc.data() as Lead;
        
        const updateData: Partial<Lead> = {};
        if (companyDescription) updateData.companyDescription = companyDescription;
        if (searchKeywords.length > 0) {
            updateData.discoveryData = { ...lead.discoveryData, searchKeywords };
        }
        if (Object.keys(updateData).length > 0) {
            await updateDoc(leadDocRef, updateData);
        }

        
        const getContactKey = (contact: {email?: string | null, phone?: string | null}) => (contact.email || '').toLowerCase();
        
        // This is a safety check. The `contacts` subcollection should exist, but let's be defensive.
        const leadWithContacts = await getDoc(leadDocRef);
        const existingLeadData = leadWithContacts.data() as Lead;
        const existingContactsList = existingLeadData.contacts || [];

        const existingContacts = new Set(existingContactsList.map(getContactKey));
        
        const uniqueNewContacts = foundContacts.filter((contact: any) => {
            if (!contact.email) return false;
            const contactKey = getContactKey(contact);
            return !existingContacts.has(contactKey);
        });
        
        console.log(`Found ${uniqueNewContacts.length} new unique contacts to add.`);
        
        const savedContacts: Contact[] = [];
        for (const contact of uniqueNewContacts) {
            if (contact.email) {
                const contactData = {
                    name: contact.name,
                    title: contact.title || 'N/A',
                    email: contact.email,
                    phone: contact.phone || 'N/A',
                };
                const contactId = await addContactToLead(leadId, contactData);
                const newContactWithId: Contact = { ...contactData, id: contactId };
                savedContacts.push(newContactWithId);
            }
        }

        return {
            logoUrl: hunterData?.data?.logo_url,
            contacts: savedContacts,
            siteAnalysis: `Found and saved ${savedContacts.length} new contacts via Hunter.io.`,
            companyDescription: companyDescription,
            searchKeywords: searchKeywords,
        };

    } catch (error: any) {
        if (error.name === 'AbortError') {
            console.error('Error during website prospecting with Hunter.io: API call timed out.');
            throw new Error('The request to the prospecting service timed out.');
        }
        console.error('Error during website prospecting with Hunter.io:', error);
        throw new Error('An error occurred while prospecting the website.');
    }
  }
);
    

