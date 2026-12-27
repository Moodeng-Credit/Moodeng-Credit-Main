import AreaTestSection from '@/app/admin/areaTest/AreaTestSection';
import { AREA_TEST_SAMPLE } from '@/app/admin/areaTest/areaTestSamples';

// DEV only (/area-test-preview): the test box with made-up people, to look at it without an admin sign-in.
export default function AreaTestPreview() {
   return (
      <main className="min-h-screen bg-[#12052b] p-4 sm:p-8">
         <div className="mx-auto max-w-4xl">
            <AreaTestSection load={() => Promise.resolve(AREA_TEST_SAMPLE)} />
         </div>
      </main>
   );
}
