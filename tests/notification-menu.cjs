module.exports=async function toggleNotifications(page){
  if(await page.locator('#workspace-notifications').isVisible()){
    await page.locator('#notifications-close').click();
    return;
  }
  await page.locator('#sidebar-profile').click();
  await page.locator('#notifications-toggle').click();
};
