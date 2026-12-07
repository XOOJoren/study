import { formatClock, formatDay } from "../lib/format";
import Card from './Card.tsx'



export type AttendanceRow = {
    id: number
    displayName: string
    checkInAt: string
    checkOutAt: string | null
}

export default function AttendanceTable ({rows}: { rows: AttendanceRow[]}) {
    return (

        <Card className="overflow-hidden">
            <div className="overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left text-sm">
                    <thead className="border-b border-xoo-grey-100 text-xoo-grey-500">
                        <tr>
                            <th scope="col" className="px-4 py-3 font-medium">Member</th>
                            <th scope="col" className="px-4 py-3 font-medium">Date</th>
                            <th scope="col" className="px-4 py-3 font-medium">Check In</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-xoo-grey-100">
                        {rows.map((row) =>(
                            <tr key={row.id}>
                                  <td className="px-4 py-3 font-medium text-xoo-charcoal">{row.displayName}</td>
                                   <td className="px-4 py-3 text-xoo-grey-500">{formatDay(row.checkInAt)}</td>
                <td className="px-4 py-3 text-xoo-charcoal">{formatClock(row.checkInAt)}</td>
                <td className="px-4 py-3 text-xoo-charcoal">{row.checkOutAt ? formatClock(row.checkOutAt) : '-'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Card>
    )
}