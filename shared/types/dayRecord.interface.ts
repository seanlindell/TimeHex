export interface dayRecordType { 
    totalPercentage: number | null, 
    goalStatuses: { 
        name: string | null,
        code: string | null, 
        color: string | null, 
        min: number | null, 
        max: number | null, 
        duration: number, 
        weight: string | number | null 
    }[] 
}