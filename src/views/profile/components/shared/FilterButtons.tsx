interface FilterButtonsProps {
   userRole: string;
}

export default function FilterButtons({ userRole }: FilterButtonsProps) {
   const isLender = userRole === 'lender';

   return (
      <div className="flex justify-between items-center mb-4">
         <button
            className="border border-[#2a56f4] text-[#2a56f4] font-semibold text-xs rounded-md px-4 py-2 flex items-center space-x-1"
            type="button"
         >
            <span>{isLender ? 'ALL FUNDINGS' : 'ALL LOANS'}</span>
            <i className="fas fa-filter text-xs"></i>
         </button>
         <button className="border border-[#6b7280] text-[#6b7280] text-xs rounded-md px-4 py-2 flex items-center space-x-2" type="button">
            <i className="fas fa-search"></i>
            <span>{isLender ? 'SEARCH FUNDINGS' : 'SEARCH LOANS'}</span>
         </button>
      </div>
   );
}
