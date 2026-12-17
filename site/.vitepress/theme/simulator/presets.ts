// Machines the simulator can put a stack on, as data. Every figure was read from the source named beside it on
// the date in `checked`; nothing here is from memory. Prices are on-demand, Linux, us-east-1, in US dollars per hour.

export const CHECKED = '2026-12-17'

export const SOURCES = {
    ec2Prices: {
        url: 'https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/US%20East%20(N.%20Virginia)/Linux/index.json',
        published: '2026-12-17T00:26:33Z',
    },
    rdsPrices: {
        url: 'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/us-east-1/index.csv',
        published: '2026-12-15T22:31:55Z',
    },
    // vCPUs, cores, threads per core, memory and processor
    ec2Specs: ['https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html', 'https://docs.aws.amazon.com/ec2/latest/instancetypes/co.html'],
    // Baseline, credits per hour and the most an instance can hold
    burstCredits: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html',
    // Price of CPU above the baseline in unlimited mode. Read from the page through an automated summary;
    // the T3 figure is also in the worked example of AWS's unlimited-mode documentation.
    burstSurcharge: 'https://aws.amazon.com/ec2/pricing/on-demand/',
    // Single-core score: stress-ng 0.17.08, `stress-ng --metrics --cpu 1 --cpu-method div16 -t 10`, bogo operations
    // per second in real time, as run by Spare Cores in its ghcr.io/sparecores/stress-ng image. The first line of
    // data/aws/<type>/0/stressngfull/stdout. The bench host's score has to come from the same command.
    scores: {
        url: 'https://github.com/SpareCores/sc-inspector-data',
        file: 'https://raw.githubusercontent.com/SpareCores/sc-inspector-data/main/data/aws/<type>/0/stressngfull/stdout',
        toolVersion: '0.17.08',
        licence: 'CC BY-SA 4.0',
        licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
        // Spare Cores prescribes no wording. This names the work, its author, the source and the licence, and says
        // nothing was changed, which is what the licence asks for.
        attribution: 'Single-core scores from Spare Cores Inspector Data (https://github.com/SpareCores/sc-inspector-data) by Spare Cores, licensed CC BY-SA 4.0. Values are unchanged.',
    },
} as const

// The bench host's score from the same stress-ng command as the presets below. Not measured yet: while this is null
// the model takes every machine to be exactly as fast as the bench host, and the page has to say so.
export const HOST_SCORE: number | null = null

// A burstable instance earns credits; one credit is one vCPU flat out for a minute
export interface BurstCredits {
    // Share of each vCPU that can be used indefinitely
    baseline: number
    creditsPerHour: number
    maxCredits: number
    // Per vCPU-hour above the baseline in unlimited mode, which is how these families launch by default
    surchargePerVcpuHour: number
}

export interface Ec2Preset {
    type: string
    family: 'burstable' | 'general purpose' | 'compute optimised'
    arch: 'x86_64' | 'arm64'
    vcpus: number
    cores: number
    // 2 means a vCPU is a hyperthread and two of them share a core
    threadsPerCore: number
    memoryGiB: number
    processor: string
    hourly: number
    // stress-ng div16 on one vCPU, and on all of them at once. The second shows what the hyperthreads add.
    score: number | null
    scoreAllVcpus: number | null
    scoreMeasured: string | null
    burst?: BurstCredits
}

export const EC2_PRESETS: Ec2Preset[] = [
    {
        type: 't3.medium',
        family: 'burstable',
        arch: 'x86_64',
        vcpus: 2,
        cores: 1,
        threadsPerCore: 2,
        memoryGiB: 4,
        processor: 'Intel Skylake P-8175',
        hourly: 0.0416,
        // Low for this processor. Spare Cores does not say whether the instance was bursting when it was measured.
        score: 897.88,
        scoreAllVcpus: 1381.86,
        scoreMeasured: '2024-09-25',
        burst: { baseline: 0.2, creditsPerHour: 24, maxCredits: 576, surchargePerVcpuHour: 0.05 },
    },
    {
        type: 't4g.medium',
        family: 'burstable',
        arch: 'arm64',
        vcpus: 2,
        cores: 2,
        threadsPerCore: 1,
        memoryGiB: 4,
        processor: 'AWS Graviton2',
        hourly: 0.0336,
        score: 1512.88,
        scoreAllVcpus: 2867.47,
        scoreMeasured: '2024-09-25',
        burst: { baseline: 0.2, creditsPerHour: 24, maxCredits: 576, surchargePerVcpuHour: 0.04 },
    },
    {
        type: 'm7i.large',
        family: 'general purpose',
        arch: 'x86_64',
        vcpus: 2,
        cores: 1,
        threadsPerCore: 2,
        memoryGiB: 8,
        processor: 'Intel Xeon Sapphire Rapids',
        hourly: 0.1008,
        score: 1845.29,
        scoreAllVcpus: 1895.08,
        scoreMeasured: '2024-09-25',
    },
    {
        type: 'm7g.large',
        family: 'general purpose',
        arch: 'arm64',
        vcpus: 2,
        cores: 2,
        threadsPerCore: 1,
        memoryGiB: 8,
        processor: 'AWS Graviton3',
        hourly: 0.0816,
        score: 1532.88,
        scoreAllVcpus: 3040.69,
        scoreMeasured: '2024-09-24',
    },
    {
        type: 'm8g.large',
        family: 'general purpose',
        arch: 'arm64',
        vcpus: 2,
        cores: 2,
        threadsPerCore: 1,
        memoryGiB: 8,
        processor: 'AWS Graviton4',
        hourly: 0.08976,
        score: 1707.09,
        scoreAllVcpus: 3402.97,
        scoreMeasured: '2024-09-25',
    },
    {
        type: 'c7i.xlarge',
        family: 'compute optimised',
        arch: 'x86_64',
        vcpus: 4,
        cores: 2,
        threadsPerCore: 2,
        memoryGiB: 8,
        processor: 'Intel Xeon Sapphire Rapids',
        hourly: 0.1785,
        score: 1990.39,
        scoreAllVcpus: 4030.98,
        scoreMeasured: '2024-09-25',
    },
    {
        type: 'c7g.xlarge',
        family: 'compute optimised',
        arch: 'arm64',
        vcpus: 4,
        cores: 4,
        threadsPerCore: 1,
        memoryGiB: 8,
        processor: 'AWS Graviton3',
        hourly: 0.145,
        score: 1532.58,
        scoreAllVcpus: 6111.85,
        scoreMeasured: '2024-09-25',
    },
    {
        type: 'c8g.xlarge',
        family: 'compute optimised',
        arch: 'arm64',
        vcpus: 4,
        cores: 4,
        threadsPerCore: 1,
        memoryGiB: 8,
        processor: 'AWS Graviton4',
        hourly: 0.15952,
        score: 1707.19,
        scoreAllVcpus: 6817.37,
        scoreMeasured: '2024-09-25',
    },
    {
        type: 'c7a.xlarge',
        family: 'compute optimised',
        arch: 'x86_64',
        vcpus: 4,
        cores: 4,
        threadsPerCore: 1,
        memoryGiB: 8,
        processor: 'AMD EPYC 9R14',
        hourly: 0.20528,
        score: 3077.58,
        scoreAllVcpus: 12265.54,
        scoreMeasured: '2024-09-25',
    },
    {
        type: 'c8g.2xlarge',
        family: 'compute optimised',
        arch: 'arm64',
        vcpus: 8,
        cores: 8,
        threadsPerCore: 1,
        memoryGiB: 16,
        processor: 'AWS Graviton4',
        hourly: 0.31904,
        score: 1706.99,
        scoreAllVcpus: 13647.2,
        scoreMeasured: '2024-09-25',
    },
]

export interface RdsPreset {
    type: string
    family: 'burstable' | 'general purpose'
    vcpus: number
    // The RDS price list gives vCPUs, memory and processor. Cores and threads are those of the EC2 type on the same processor.
    cores: number
    threadsPerCore: number
    memoryGiB: number
    processor: string
    // RDS for MySQL, storage and I/O not included
    hourly: number
    hourlyMultiAz: number
    // stress-ng cannot run on a managed database. This is the score of the EC2 type named in scoreFrom, which
    // AWS lists with the same processor: a stand-in, not a measurement of the database class.
    score: number | null
    scoreFrom: string
    scoreMeasured: string | null
}

export const RDS_PRESETS: RdsPreset[] = [
    // Burstable too, but the credit figures above were checked for EC2 only
    { type: 'db.t4g.medium', family: 'burstable', vcpus: 2, cores: 2, threadsPerCore: 1, memoryGiB: 4, processor: 'AWS Graviton2', hourly: 0.065, hourlyMultiAz: 0.129, score: 1512.88, scoreFrom: 't4g.medium', scoreMeasured: '2024-09-25' },
    { type: 'db.m7g.large', family: 'general purpose', vcpus: 2, cores: 2, threadsPerCore: 1, memoryGiB: 8, processor: 'AWS Graviton3', hourly: 0.168, hourlyMultiAz: 0.337, score: 1532.88, scoreFrom: 'm7g.large', scoreMeasured: '2024-09-24' },
    { type: 'db.m7g.xlarge', family: 'general purpose', vcpus: 4, cores: 4, threadsPerCore: 1, memoryGiB: 16, processor: 'AWS Graviton3', hourly: 0.337, hourlyMultiAz: 0.674, score: 1533.49, scoreFrom: 'm7g.xlarge', scoreMeasured: '2024-09-25' },
    { type: 'db.m7g.2xlarge', family: 'general purpose', vcpus: 8, cores: 8, threadsPerCore: 1, memoryGiB: 32, processor: 'AWS Graviton3', hourly: 0.674, hourlyMultiAz: 1.348, score: 1532.49, scoreFrom: 'm7g.2xlarge', scoreMeasured: '2024-09-25' },
]
